/**
 * Musey Software Factory — T3 Code workflow (dev-factory).
 *
 * 一条 run 负责一个 spec 拆出来的所有 ticket：
 *   读 ready-for-agent 的 issue -> 并发池(默认 4) -> 每个 ticket 一个写手线程(独立 worktree)
 *   -> 独立审查线程(code-review) -> 返工(最多 maxRework 轮) -> 等 CI
 *   -> 自动合并 -> 全部结束后问人要一句「部署吗」
 *
 * 放在 ~/.t3/workflows/dev-factory.ts，T3 服务会自动加载。
 * 必须由 T3 Code 服务运行（Workflows 需在 Settings → Labs → Workflows 打开）。
 */

import { execFile } from "node:child_process";

const {
  workflow,
  step,
  agent,
  ask,
  stop,
  title,
  within,
  issues,
  pullRequests,
  Issue,
} = T3;

// ---------- 输入 / 输出结构 ----------

const FactoryInput = Schema.Struct({
  /** 项目路径（已注册到 T3 的文件夹）或项目 id。 */
  project: Schema.String,
  /** 选哪些 issue：不传 tickets 时，取 state=open 且带这个 label 的全部 issue。 */
  label: Schema.optional(Schema.String),
  /** 只跑指定的 issue（url / #123 / 123 都可以）。 */
  tickets: Schema.optional(Schema.Array(Schema.String)),
  /** 同时最多几个 ticket 在写代码，默认 4，范围 1–8。 */
  maxBuilders: Schema.optional(Schema.Number),
  /** 审查不通过后最多返工几轮，默认 2。总审查轮数 = maxRework + 1。 */
  maxRework: Schema.optional(Schema.Number),
  /** 合并方式：squash / merge / rebase，默认 squash。 */
  mergeMethod: Schema.optional(Schema.Literals(["squash", "merge", "rebase"])),
  /** 默认分支名，默认 main。worktree 从 origin/<baseBranch> 开。 */
  baseBranch: Schema.optional(Schema.String),
  /** 等 CI 的超时时间，默认 2 hours。 */
  ciTimeout: Schema.optional(Schema.String),
  /** 单个写手/审查线程的单次超时，默认 90 minutes。 */
  ticketTimeout: Schema.optional(Schema.String),
  /** 人批准部署后要执行的 shell 命令（在 deployCwd 里跑）。不填则只报告、不部署。 */
  deployCommand: Schema.optional(Schema.String),
  /** 部署命令的工作目录，默认项目根目录。 */
  deployCwd: Schema.optional(Schema.String),
  /** 验收前在 workflow 里对 PR 分支真实跑一遍测试的命令（比如 "npm test"）。不填跳过这道门。 */
  testCommand: Schema.optional(Schema.String),
});

const BuildOutput = Schema.Struct({
  prUrl: Schema.String,
  branch: Schema.String,
  summary: Schema.String,
  testsPassed: Schema.Boolean,
});

const ReviewOutput = Schema.Struct({
  verdict: Schema.Literals(["PASS", "FAIL"]),
  summary: Schema.String,
  findings: Schema.Array(Schema.String),
});

const TicketReport = Schema.Struct({
  key: Schema.String,
  title: Schema.String,
  url: Schema.String,
  status: Schema.Literals(["merged", "blocked"]),
  prUrl: Schema.optional(Schema.String),
  summary: Schema.optional(Schema.String),
  reason: Schema.optional(Schema.String),
});

const DeployOutput = Schema.Struct({
  stdout: Schema.String,
  stderr: Schema.String,
});

const FactoryReport = Schema.Struct({
  project: Schema.String,
  merged: Schema.Number,
  blocked: Schema.Number,
  rejections: Schema.optional(Schema.Number),
  tickets: Schema.Array(TicketReport),
  deploy: Schema.optional(
    Schema.Struct({
      ran: Schema.Boolean,
      output: Schema.String,
    }),
  ),
});

// ---------- 小工具 ----------

const clampInt = (value, fallback, min, max) => {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.max(min, Math.min(max, n));
};

const clip = (text, max = 200) => {
  const line = String(text ?? "").replace(/\s+/g, " ").trim();
  if (line.length <= max) return line;
  return `${line.slice(0, max - 1)}…`;
};

const isHttpUrl = (value) => typeof value === "string" && /^https?:\/\//.test(value);

const sq = (value) => `'${String(value).replace(/'/g, `'\\''`)}'`;

// 在临时 worktree 里检出 PR 分支并跑测试命令；结束后自动清掉 worktree
const verifyBranchScript = (project, branch, testCommand) =>
  [
    "set -e",
    `PROJECT=${sq(project)}`,
    `BRANCH=${sq(branch)}`,
    `TEST_COMMAND=${sq(testCommand)}`,
    'd="$(mktemp -d "${TMPDIR:-/tmp}/factory-verify-XXXXXX")"',
    `trap 'git -C "$PROJECT" worktree remove --force "$d" >/dev/null 2>&1 || true; rm -rf "$d"' EXIT`,
    'git -C "$PROJECT" fetch -q origin "$BRANCH"',
    'git -C "$PROJECT" worktree add -q --detach "$d" FETCH_HEAD',
    'cd "$d"',
    'sh -c "$TEST_COMMAND"',
  ].join("\n");

const reviewFindings = (value) =>
  Array.isArray(value.findings) && value.findings.length > 0
    ? value.findings
    : [value.summary || "没写原因"];

const dedupeTickets = (list) => {
  const seen = new Set();
  const out = [];
  for (const issue of list) {
    if (!issue || seen.has(issue.key)) continue;
    seen.add(issue.key);
    out.push(issue);
  }
  return out.sort(
    (a, b) =>
      String(a.createdAt ?? "").localeCompare(String(b.createdAt ?? "")) ||
      String(a.key ?? "").localeCompare(String(b.key ?? "")),
  );
};

const runShell = (command, cwd) =>
  Effect.tryPromise({
    try: () =>
      new Promise((resolve, reject) => {
        execFile(
          "/bin/sh",
          ["-c", command],
          { cwd, maxBuffer: 32 * 1024 * 1024, timeout: 30 * 60 * 1000 },
          (error, stdout, stderr) => {
            if (error) {
              reject(new Error(`${error.message}\n${String(stderr ?? "").slice(-2000)}`));
              return;
            }
            resolve({
              stdout: String(stdout ?? "").slice(-4000),
              stderr: String(stderr ?? "").slice(-2000),
            });
          },
        );
      }),
    catch: (error) => (error instanceof Error ? error : new Error(String(error))),
  });

const subjectLines = (ticket) => [
  `Issue: ${ticket.displayKey} ${ticket.title}`,
  ...(ticket.url ? [`Issue 链接: ${ticket.url}`] : []),
];

// ---------- 给代理的说明书 ----------

const buildBrief = (ticket, baseBranch) =>
  [
    `你是软件工厂的写手。目标：完成 GitHub issue ${ticket.displayKey}，开一个能自动合并的 PR。`,
    ``,
    `Issue: ${ticket.displayKey} ${ticket.title}`,
    `链接: ${ticket.url}`,
    ``,
    `工作步骤：`,
    `1. 先读 issue：gh issue view ${ticket.url} --json title,body,comments,labels`,
    `2. 先加载 musey-builder:builder-mode 这个 skill；skill 列表里没有它的话，在 ~/.codex/plugins/ 下找到 musey-builder，读它的 skills/builder-mode/SKILL.md。按它引用的 feature playbook（新功能）或 bug-fix playbook（修 bug）工作。`,
    `3. 查第三方库文档用 Context7 MCP；在大仓库里查符号、调用关系用 Serena MCP。`,
    `4. 改代码并写测试。必须真的跑过仓库自己的测试命令（看 package.json 和 AGENTS.md），没跑过不许说通过。`,
    `5. 提交并推送（你已经在独立 worktree 的分支上）：git add -A && git commit -m "..." && git push -u origin HEAD`,
    `6. 创建 PR：gh pr create --base ${baseBranch} --fill。PR 正文里必须写 Closes ${ticket.url}，并写清改了什么、怎么验证的。`,
    `7. 最后调用 t3_submit_output 提交结果，JSON 结构：`,
    `   {"prUrl":"<PR 链接>","branch":"<分支名>","summary":"<一两句话>","testsPassed":true}`,
    ``,
    `规则：`,
    `- 只做这个 issue 要求的事，不顺手重构无关代码。`,
    `- 测试不过就不要开 PR、不要提交成功结果，先修到过。`,
    `- issue 有歧义就按最合理的解释做，并在 summary 里写清你的假设。`,
    `- 收尾前对照 docs/discipline/definition-of-done.md 逐条自查（仓库里有这个文件才读）。`,
    `- 不要合并 PR，不要部署，不要动别的 issue。`,
  ].join("\n");

const reviewBrief = (ticket, prUrl, previousFindings, context) =>
  [
    `你是独立审查者。只审查，不改任何文件，不 push。`,
    ``,
    `PR: ${prUrl}`,
    ...subjectLines(ticket),
    ...(context ? [``, context] : []),
    ``,
    `步骤：`,
    `1. gh pr view ${prUrl} --json title,body,files,headRefName`,
    `2. gh pr diff ${prUrl}`,
    `3. 读仓库规范：AGENTS.md、docs/agents/ 下的文件（存在的话）；工程纪律在 docs/discipline/（存在的话）：definition-of-done.md、review-testing.md 必读，按改动面看 review-security.md / review-performance.md / review-accessibility.md。`,
    `4. 先加载 code-review 这个 skill，按它的方法审，只看两件事：Spec（改动是否满足上面写的要求）和 Standards（是否违反仓库写明的规范）。按五轴过一遍：正确、可读、架构、安全、性能。`,
    `5. 给结论 PASS 或 FAIL：`,
    `   - FAIL 只用于：正确性 bug、漏掉 issue 明确要求的行为、关键行为没有测试、违反仓库规范。`,
    `   - 纯风格偏好或可做可不做的改进 → PASS，写进 summary 就行。`,
    previousFindings && previousFindings.length
      ? `\n上一轮提过的问题（确认是否已修好）：\n${previousFindings.map((item) => `- ${item}`).join("\n")}`
      : ``,
    ``,
    `6. 最后调用 t3_submit_output 提交结果，JSON 结构：`,
    `   {"verdict":"PASS","summary":"<一句话结论>","findings":["<文件: 问题和改法>"]}`,
  ].join("\n");

const acceptBrief = (ticket, prUrl, previousFindings, context) =>
  [
    `你是独立验收员。只核对验收标准，不改任何文件，不 push。`,
    ``,
    `PR: ${prUrl}`,
    ...subjectLines(ticket),
    ...(context ? [``, context] : []),
    ``,
    `步骤：`,
    ticket.url
      ? `1. 读需求：gh issue view ${ticket.url} --json title,body,comments,labels（验收标准在正文里；没有单列就按正文要求）。`
      : `1. 读需求：看上面的打回原因。`,
    `2. 读改动：gh pr view ${prUrl} --json title,body,files && gh pr diff ${prUrl}。`,
    `3. 读工程纪律（仓库里存在才读）：docs/discipline/definition-of-done.md 必读；review-testing.md 必读；按改动面选读 review-security.md（鉴权、输入、数据、文件、命令）、review-performance.md（查询、渲染、循环、缓存）、review-accessibility.md（界面改动）。`,
    `4. 逐条判定：满足 / 未满足 / 未验证，每条给可复核证据（PR、commit、测试命令的真实输出）。需要时自己跑仓库的测试命令确认，不凭描述下结论。`,
    `5. 结论只有两种：`,
    `   - 全部满足 → PASS，summary 一句话。`,
    `   - 有任何一条未满足或未验证 → FAIL（= 打回），findings 逐条写：哪条没过、为什么、怎么改。`,
    previousFindings && previousFindings.length
      ? `\n上一轮提过的问题（确认是否已修好）：\n${previousFindings.map((item) => `- ${item}`).join("\n")}`
      : ``,
    ``,
    `6. 最后调用 t3_submit_output 提交结果，JSON 结构：`,
    `   {"verdict":"PASS","summary":"<一句话结论>","findings":["<未过项 + 改法>"]}`,
  ].join("\n");

const rejectBrief = (reason, results, baseBranch) =>
  [
    `用户验收没通过，打回了上一批已合并的改动。请按打回原因修好，开一个新的 PR。`,
    ``,
    `打回原因：`,
    reason,
    ``,
    `上一批已合并的 PR：`,
    ...results
      .filter((item) => item.prUrl)
      .map((item) => `- #${item.key} ${item.title} ${item.prUrl}${item.summary ? ` — ${clip(item.summary, 160)}` : ""}`),
    ``,
    `步骤：`,
    `1. 你已经在独立 worktree 的分支上（从 origin/${baseBranch} 开的）。先核对现状：读打回原因，用 gh pr diff / gh issue view 看清楚已合并的改动。`,
    `2. 找到根因再改，改代码并补测试；真跑仓库自己的测试命令，全过才提交。`,
    `3. git add -A && git commit -m "..." && git push -u origin HEAD`,
    `4. gh pr create --base ${baseBranch} --fill；PR 正文写清对应哪条打回原因、改了什么、怎么验证的。`,
    `5. 最后调用 t3_submit_output 提交结果，JSON 结构：`,
    `   {"prUrl":"<PR 链接>","branch":"<分支名>","summary":"<一两句话>","testsPassed":true}`,
    ``,
    `规则：只修打回原因指向的问题，不顺手重构；测试不过不要开 PR；不要合并 PR，不要部署。`,
  ].join("\n");

const reworkBrief = (ticket, findings) =>
  [
    `审查没通过，请按下面的意见修改这个 PR（同一个分支），修完重新跑测试并推送，然后调用 t3_submit_output 提交同样的结构。`,
    ``,
    `Issue: ${ticket.displayKey} ${ticket.title} (${ticket.url})`,
    ``,
    `审查意见：`,
    ...findings.map((item) => `- ${item}`),
    ``,
    `做完再交一次：{"prUrl":"<PR 链接>","branch":"<分支名>","summary":"<改了什么>","testsPassed":true}`,
  ].join("\n");

const fixCiBrief = (ticket, prUrl) =>
  [
    `PR 的 CI 检查失败了。请在当前分支修好，跑过测试，提交并推送（git add -A && git commit -m "..." && git push），然后调用 t3_submit_output 提交同样的结构。`,
    ``,
    `PR: ${prUrl}`,
    `Issue: ${ticket.displayKey} ${ticket.title}`,
    ``,
    `先看失败原因：gh pr checks ${prUrl}，再 gh run view --log-failed（或看 checks 给的链接）。只修和这次失败有关的东西。`,
  ].join("\n");

const blockComment = (stage, reason, detail) =>
  [
    `软件工厂：这个 ticket 在「${stage}」阶段被卡住了，已暂停，**没有合并**。`,
    ``,
    `原因：${reason}`,
    detail ? `\n详情：${clip(detail, 800)}` : ``,
    ``,
    `处理完之后，重新启动 dev-factory 并带上这个 issue 的链接即可。`,
  ]
    .filter(Boolean)
    .join("\n");

// ---------- workflow ----------

workflow(
  "dev-factory",
  {
    version: 2,
    payload: FactoryInput,
    returns: FactoryReport,
    asks: { deploy: "验收 / 部署审批" },
  },
  Effect.fn(function* (payload) {
    const project = payload.project;
    const baseBranch = payload.baseBranch ?? "main";
    const label = payload.label ?? "ready-for-agent";
    const maxBuilders = clampInt(payload.maxBuilders, 4, 1, 8);
    const maxRework = clampInt(payload.maxRework, 2, 0, 5);
    const totalRounds = maxRework + 1;
    const ciTimeout = payload.ciTimeout ?? "2 hours";
    const ticketTimeout = payload.ticketTimeout ?? "90 minutes";
    const mergeMethod = payload.mergeMethod ?? "squash";
    const projectName = project.split("/").filter(Boolean).pop() ?? project;

    yield* title(`dev-factory · ${projectName}`);

    // 1. 选出要做的 ticket
    const tickets = yield* step(
      "select-tickets",
      { returns: Schema.Array(Issue) },
      Effect.gen(function* () {
        const labelled = yield* issues.list({ project, state: "open", labels: [label], limit: 100 });
        const wanted = (payload.tickets ?? []).map((value) => String(value).trim().toLowerCase()).filter(Boolean);
        if (wanted.length === 0) return dedupeTickets(labelled);

        const wantedSet = new Set(wanted);
        const open = yield* issues.list({ project, state: "open", limit: 300 });
        const pool = dedupeTickets([...open, ...labelled]);
        return pool.filter((issue) => {
          const candidates = [issue.url, issue.key, issue.displayKey, `#${issue.key}`];
          return candidates.some((value) => wantedSet.has(String(value ?? "").trim().toLowerCase()));
        });
      }),
    );

    if (tickets.length === 0) {
      return yield* stop(`没有找到可开工的 issue（label=${label}）`);
    }

    yield* title(`dev-factory · ${tickets.length} 个 issue · ${projectName}`);

    // 质量门：独立审查 -> 等 CI -> 独立验收；不过就自动打回写手重做（最多 totalRounds 轮，共用 maxRework 预算）
    const qualityGate = ({ tag, ticket, thread, prUrl, summary, context, branch }) =>
      Effect.gen(function* () {
        let findings = [];
        let workThread = thread;
        let workPr = prUrl;
        let workSummary = summary;
        let workBranch = branch;

        for (let round = 1; round <= totalRounds; round += 1) {
          let failure = null;

          // 代码门 1：PR 本身要合规（不是 draft、状态 OPEN、正文带 Closes <issue 链接>）
          if (round === 1) {
            const prCheck = yield* step.try(
              `${tag}-pr-check`,
              {
                returns: Schema.Struct({
                  body: Schema.String,
                  isDraft: Schema.Boolean,
                  state: Schema.String,
                }),
              },
              Effect.gen(function* () {
                const out = yield* runShell(`gh pr view ${sq(workPr)} --json body,isDraft,state`, project);
                const data = JSON.parse(out.stdout);
                if (data.isDraft === true) throw new Error("PR 还是 draft");
                if (data.state && data.state !== "OPEN") throw new Error(`PR 状态是 ${data.state}`);
                if (ticket.url && !String(data.body ?? "").includes(ticket.url)) {
                  throw new Error(`PR 正文没有写 Closes ${ticket.url}`);
                }
                return {
                  body: String(data.body ?? ""),
                  isDraft: Boolean(data.isDraft),
                  state: String(data.state ?? ""),
                };
              }),
            );
            if (prCheck.outcome !== "done") {
              return { ok: false, stage: "pr-check", reason: "PR 不符合要求", detail: String(prCheck.reason ?? "") };
            }
          }

          const review = yield* agent.try(`${tag}-review-${round}`, {
            project,
            brief: reviewBrief(ticket, workPr, findings, context),
            returns: ReviewOutput,
            runtimeMode: "full-access",
            title: `审查 ${ticket.displayKey} R${round}`,
            timeout: "45 minutes",
          });
          if (review.outcome !== "done") {
            return { ok: false, stage: `review-${round}`, reason: "审查线程失败", detail: String(review.reason ?? "") };
          }
          if (review.value.verdict !== "PASS") {
            findings = reviewFindings(review.value);
            failure = { stage: "review", reason: "审查没通过" };
          }

          if (!failure) {
            // 等 CI（失败允许写手修一次）
            let ciOk = false;
            let ciReason = "";
            for (let attempt = 1; attempt <= 2; attempt += 1) {
              const standing = yield* pullRequests.wait(
                `${tag}-ci-${round}-${attempt}`,
                { project, url: workPr },
                { until: "checks", timeout: ciTimeout },
              );
              if (Option.isNone(standing)) {
                ciReason = `等 CI 超时（${ciTimeout}）`;
                break;
              }
              const state = standing.value;
              if (state.state === "merged") {
                ciOk = true;
                break;
              }
              if (state.state !== "open") {
                ciReason = `PR 状态是 ${state.state}`;
                break;
              }
              if (state.checks === "passing" || state.checks === "none") {
                ciOk = true;
                break;
              }
              if (state.checks === "pending") {
                ciReason = "CI 一直没有跑完";
                break;
              }

              // checks === "failing"
              ciReason = "CI 红了";
              if (attempt === 2) break;

              const fix = yield* agent.try(`${tag}-fix-ci-${round}-${attempt}`, {
                thread: workThread,
                brief: fixCiBrief(ticket, workPr),
                returns: BuildOutput,
                timeout: "45 minutes",
              });
              if (fix.outcome !== "done") {
                ciReason = "修 CI 的写手线程失败";
                break;
              }
              workThread = fix.thread;
              workPr = isHttpUrl(fix.value.prUrl) ? fix.value.prUrl : workPr;
              workSummary = fix.value.summary || workSummary;
              workBranch = fix.value.branch || workBranch;
              ciReason = "";
            }
            if (!ciOk) failure = { stage: "ci", reason: "CI 未通过", detail: ciReason };
          }

          // 代码门 2：配了 testCommand 就在临时 worktree 里对 PR 分支真跑一遍测试，不靠写手自报
          if (!failure && payload.testCommand) {
            const verified = yield* step.try(
              `${tag}-verify-${round}`,
              { returns: DeployOutput },
              runShell(verifyBranchScript(project, workBranch, payload.testCommand), project),
            );
            if (verified.outcome !== "done") {
              failure = { stage: "verify", reason: "本地测试没通过", detail: String(verified.reason ?? "") };
            }
          }

          if (!failure) {
            const accept = yield* agent.try(`${tag}-accept-${round}`, {
              project,
              brief: acceptBrief(ticket, workPr, findings, context),
              returns: ReviewOutput,
              runtimeMode: "full-access",
              title: `验收 ${ticket.displayKey} R${round}`,
              timeout: "45 minutes",
            });
            if (accept.outcome !== "done") {
              return { ok: false, stage: `accept-${round}`, reason: "验收线程失败", detail: String(accept.reason ?? "") };
            }
            if (accept.value.verdict === "PASS") {
              return { ok: true, thread: workThread, prUrl: workPr, summary: workSummary, branch: workBranch };
            }
            findings = reviewFindings(accept.value);
            failure = { stage: "accept", reason: "验收没通过（打回）" };
          }

          if (round === totalRounds) {
            return { ok: false, stage: failure.stage, reason: `${totalRounds} 轮都没通过`, detail: findings.join(" | ") };
          }

          const rework = yield* agent.try(`${tag}-rework-${round}`, {
            thread: workThread,
            brief: reworkBrief(ticket, findings),
            returns: BuildOutput,
            timeout: "60 minutes",
          });
          if (rework.outcome !== "done") {
            return { ok: false, stage: `rework-${round}`, reason: "写手返工失败", detail: String(rework.reason ?? "") };
          }
          workThread = rework.thread;
          workPr = isHttpUrl(rework.value.prUrl) ? rework.value.prUrl : workPr;
          workSummary = rework.value.summary || workSummary;
          workBranch = rework.value.branch || workBranch;
        }

        return { ok: false, stage: "review", reason: "质量门没走完", detail: "" };
      });

    // 2. 每个 ticket 一条独立的流水线，共用 builders 并发池
    const runTicket = (ticket) =>
      Effect.gen(function* () {
        const k = ticket.key;
        const baseReport = { key: k, title: ticket.title, url: ticket.url };

        const block = (stage, reason, detail) =>
          Effect.gen(function* () {
            yield* step(
              `block-${k}-${stage}`,
              { returns: Schema.Void },
              issues.comment(ticket, blockComment(stage, reason, detail)),
            );
            return {
              ...baseReport,
              status: "blocked",
              reason: `${stage}: ${reason}${detail ? ` — ${clip(detail, 200)}` : ""}`,
            };
          });

        // 2.1 写手：新线程 + 独立 worktree
        const build = yield* agent.try(`build-${k}`, {
          project,
          issue: ticket,
          workspace: { type: "worktree", baseRef: `origin/${baseBranch}`, startFromOrigin: true },
          runtimeMode: "full-access",
          title: `写手 ${ticket.displayKey} ${clip(ticket.title, 60)}`,
          brief: buildBrief(ticket, baseBranch),
          returns: BuildOutput,
          timeout: ticketTimeout,
        });

        if (build.outcome !== "done") {
          return yield* block("build", "写手线程没有交出结果", String(build.reason ?? ""));
        }

        let thread = build.thread;
        let prUrl = build.value.prUrl;
        let summary = build.value.summary;
        let branch = build.value.branch;
        let testsPassed = build.value.testsPassed;

        if (!isHttpUrl(prUrl)) {
          return yield* block("build", "写手没有给出有效的 PR 链接", String(prUrl ?? ""));
        }
        if (testsPassed !== true) {
          return yield* block("build", "写手说测试没过", clip(summary, 300));
        }

        // 2.2 审查 -> 等 CI -> 验收；任何一环没过就自动打回写手重做（最多 totalRounds 轮）
        const gate = yield* qualityGate({ tag: `t-${k}`, ticket, thread, prUrl, summary, branch });
        if (!gate.ok) {
          return yield* block(gate.stage, gate.reason, gate.detail);
        }
        thread = gate.thread;
        prUrl = gate.prUrl;
        summary = gate.summary;
        branch = gate.branch;

        // 2.4 自动合并（不需要人点）
        const merge = yield* step.try(
          `merge-${k}`,
          { returns: Schema.Void, retry: { times: 2, schedule: Schedule.exponential("5 seconds") } },
          pullRequests.act({ project, url: prUrl }, "merge", { mergeMethod }),
        );
        if (merge.outcome !== "done") {
          return yield* block("merge", "自动合并失败", String(merge.reason ?? ""));
        }

        const after = yield* pullRequests.wait(
          `merged-${k}`,
          { project, url: prUrl },
          { until: "merged", timeout: "10 minutes" },
        );
        if (Option.isNone(after) || after.value.state !== "merged") {
          return yield* block("merge", "合并没有生效", "等待合并状态超时或 PR 被关闭");
        }

        return { ...baseReport, status: "merged", prUrl, summary };
      });

    const results = yield* Effect.all(
      tickets.map((ticket) => within("builders", { limit: maxBuilders }, runTicket(ticket))),
      { concurrency: tickets.length },
    );

    const merged = results.filter((item) => item.status === "merged");
    const blocked = results.filter((item) => item.status === "blocked");

    yield* title(`dev-factory · ${merged.length}/${tickets.length} 已合并 · ${projectName}`);

    if (merged.length === 0) {
      return {
        project,
        merged: 0,
        blocked: blocked.length,
        tickets: results,
      };
    }

    // 3. 人工验收 + 部署审批（唯一要人点的地方）：deploy 部署 / reject 打回重做 / hold 收工
    let mergedCount = merged.length;
    let rejections = 0;
    const maxRejectReworks = 3;
    let gateRound = 1;

    while (true) {
      const decision = yield* ask(`deploy-approval-${gateRound}`, {
        title: `验收：${mergedCount}/${tickets.length} 个 PR 已合并，${blocked.length} 个卡住。部署、打回、还是先不动？`,
        choices: [
          { value: "deploy", description: "验收通过：执行部署（没配 deployCommand 就只报告）" },
          { value: "reject", description: "打回：写清哪条没过，自动开线程重做、重审、重新合并后再问你", requireReason: true },
          { value: "hold", description: "先不部署，保持现状，流程结束" },
        ],
        kind: "deploy",
        data: results,
        timeout: "7 days",
      });

      if (Option.isNone(decision)) {
        return yield* stop(`部署审批超时（已合并 ${mergedCount} 个 PR，改动保留）`);
      }
      const answer = decision.value;
      if (answer.choice === "deploy") break;
      if (answer.choice !== "reject") {
        return yield* stop(`未批准部署（已合并 ${mergedCount} 个 PR，改动保留）`);
      }

      // 打回：按用户写的原因开新线程重做，重走一遍质量门和合并，再问一次
      rejections += 1;
      const reason = String(answer.reason ?? "").trim() || "（打回没写原因）";
      if (rejections > maxRejectReworks) {
        return yield* stop(`已打回 ${rejections} 次、重做 ${maxRejectReworks} 轮仍未通过验收：${clip(reason, 300)}`);
      }

      const fix = yield* agent.try(`reject-fix-${gateRound}`, {
        project,
        workspace: { type: "worktree", baseRef: `origin/${baseBranch}`, startFromOrigin: true },
        runtimeMode: "full-access",
        title: `打回返工 ${gateRound} · ${clip(reason, 40)}`,
        brief: rejectBrief(reason, results, baseBranch),
        returns: BuildOutput,
        timeout: ticketTimeout,
      });
      if (fix.outcome !== "done") {
        return yield* stop(`打回返工线程没有交出结果：${String(fix.reason ?? "")}`);
      }
      if (!isHttpUrl(fix.value.prUrl)) {
        return yield* stop(`打回返工没有给出有效的 PR 链接：${clip(fix.value.prUrl, 200)}`);
      }
      if (fix.value.testsPassed !== true) {
        return yield* stop(`打回返工的测试没过：${clip(fix.value.summary, 300)}`);
      }

      const rejectTicket = {
        key: `reject-${gateRound}`,
        displayKey: "打回",
        title: `第 ${gateRound} 次打回：${clip(reason, 80)}`,
        url: "",
      };
      const rejectContext = [
        `打回原因（这次改动必须满足）：`,
        reason,
        ``,
        `上一批已合并的 PR：`,
        ...results
          .filter((item) => item.prUrl)
          .map((item) => `- #${item.key} ${item.title} ${item.prUrl}${item.summary ? ` — ${clip(item.summary, 160)}` : ""}`),
      ].join("\n");
      const reworkGate = yield* qualityGate({
        tag: `r${gateRound}`,
        ticket: rejectTicket,
        thread: fix.thread,
        prUrl: fix.value.prUrl,
        summary: fix.value.summary,
        context: rejectContext,
        branch: fix.value.branch,
      });
      if (!reworkGate.ok) {
        return yield* stop(`打回返工在 ${reworkGate.stage} 卡住：${reworkGate.reason} ${clip(reworkGate.detail, 300)}`);
      }

      const remerge = yield* step.try(
        `reject-merge-${gateRound}`,
        { returns: Schema.Void, retry: { times: 2, schedule: Schedule.exponential("5 seconds") } },
        pullRequests.act({ project, url: reworkGate.prUrl }, "merge", { mergeMethod }),
      );
      if (remerge.outcome !== "done") {
        return yield* stop(`打回返工的 PR 合并失败：${String(remerge.reason ?? "")}`);
      }

      const remerged = yield* pullRequests.wait(
        `reject-merged-${gateRound}`,
        { project, url: reworkGate.prUrl },
        { until: "merged", timeout: "10 minutes" },
      );
      if (Option.isNone(remerged) || remerged.value.state !== "merged") {
        return yield* stop(`打回返工的 PR 没有合并成功：${reworkGate.prUrl}`);
      }

      mergedCount += 1;
      gateRound += 1;
      yield* title(`dev-factory · ${mergedCount}/${tickets.length} 已合并（打回 ${rejections} 次）· ${projectName}`);
    }

    if (!payload.deployCommand) {
      return yield* stop("已批准部署，但没有配置 deployCommand，所以没有执行任何部署");
    }

    const deployed = yield* step(
      "deploy",
      { returns: DeployOutput },
      runShell(payload.deployCommand, payload.deployCwd ?? project),
    );

    return {
      project,
      merged: mergedCount,
      blocked: blocked.length,
      rejections,
      tickets: results,
      deploy: {
        ran: true,
        output: clip(deployed.stdout.trim() || deployed.stderr.trim() || "(部署命令没有输出)", 2000),
      },
    };
  }),
);
