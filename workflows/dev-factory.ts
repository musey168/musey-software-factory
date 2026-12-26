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
  Option,
  Schema,
  Effect,
  Schedule,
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
    `- 不要合并 PR，不要部署，不要动别的 issue。`,
  ].join("\n");

const reviewBrief = (ticket, prUrl, previousFindings) =>
  [
    `你是独立审查者。只审查，不改任何文件，不 push。`,
    ``,
    `PR: ${prUrl}`,
    `Issue: ${ticket.displayKey} ${ticket.title}`,
    `Issue 链接: ${ticket.url}`,
    ``,
    `步骤：`,
    `1. gh pr view ${prUrl} --json title,body,files,headRefName`,
    `2. gh pr diff ${prUrl}`,
    `3. 读仓库规范：AGENTS.md、docs/agents/ 下的文件（存在的话）。`,
    `4. 先加载 code-review 这个 skill，按它的方法审，只看两件事：Spec（改动是否满足 issue 的要求）和 Standards（是否违反仓库写明的规范）。`,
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
    version: 1,
    payload: FactoryInput,
    returns: FactoryReport,
    asks: { deploy: "部署审批" },
  },
  Effect.fn(function* (payload) {
    const project = payload.project;
    const baseBranch = payload.baseBranch ?? "main";
    const label = payload.label ?? "ready-for-agent";
    const maxBuilders = clampInt(payload.maxBuilders, 4, 1, 8);
    const maxRework = clampInt(payload.maxRework, 2, 0, 5);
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
        let testsPassed = build.value.testsPassed;

        if (!isHttpUrl(prUrl)) {
          return yield* block("build", "写手没有给出有效的 PR 链接", String(prUrl ?? ""));
        }
        if (testsPassed !== true) {
          return yield* block("build", "写手说测试没过", clip(summary, 300));
        }

        // 2.2 独立审查 + 返工
        const reviewRounds = maxRework + 1;
        let approved = false;
        let findings = [];

        for (let round = 1; round <= reviewRounds; round += 1) {
          const review = yield* agent.try(`review-${k}-${round}`, {
            project,
            brief: reviewBrief(ticket, prUrl, findings),
            returns: ReviewOutput,
            runtimeMode: "full-access",
            title: `审查 ${ticket.displayKey} R${round}`,
            timeout: "45 minutes",
          });

          if (review.outcome !== "done") {
            return yield* block(`review-${round}`, "审查线程失败", String(review.reason ?? ""));
          }
          if (review.value.verdict === "PASS") {
            approved = true;
            break;
          }

          findings = Array.isArray(review.value.findings) && review.value.findings.length > 0
            ? review.value.findings
            : [review.value.summary || "审查未通过，但没写原因"];

          if (round === reviewRounds) break;

          const rework = yield* agent.try(`rework-${k}-${round}`, {
            thread,
            brief: reworkBrief(ticket, findings),
            returns: BuildOutput,
            timeout: "60 minutes",
          });

          if (rework.outcome !== "done") {
            return yield* block(`rework-${round}`, "写手返工失败", String(rework.reason ?? ""));
          }
          thread = rework.thread;
          prUrl = isHttpUrl(rework.value.prUrl) ? rework.value.prUrl : prUrl;
          summary = rework.value.summary || summary;
        }

        if (!approved) {
          return yield* block("review", `${reviewRounds} 轮审查都没通过`, findings.join(" | "));
        }

        // 2.3 等 CI（失败允许写手修一次）
        let ciOk = false;
        let ciReason = "";
        const ciAttempts = 2;

        for (let attempt = 1; attempt <= ciAttempts; attempt += 1) {
          const standing = yield* pullRequests.wait(
            `ci-${k}-${attempt}`,
            { project, url: prUrl },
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
          if (attempt === ciAttempts) break;

          const fix = yield* agent.try(`fix-ci-${k}-${attempt}`, {
            thread,
            brief: fixCiBrief(ticket, prUrl),
            returns: BuildOutput,
            timeout: "45 minutes",
          });
          if (fix.outcome !== "done") {
            ciReason = "修 CI 的写手线程失败";
            break;
          }
          thread = fix.thread;
          prUrl = isHttpUrl(fix.value.prUrl) ? fix.value.prUrl : prUrl;
          summary = fix.value.summary || summary;
          ciReason = "";
        }

        if (!ciOk) {
          return yield* block("ci", "CI 未通过", ciReason);
        }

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

    // 3. 人工验收 + 部署审批（唯一要人点的地方）
    const decision = yield* ask("deploy-approval", {
      title: `验收：${merged.length}/${tickets.length} 个 PR 已合并，${blocked.length} 个卡住。现在部署吗？`,
      choices: ["deploy", "hold"],
      kind: "deploy",
      data: results,
      timeout: "7 days",
    });

    if (Option.isNone(decision) || decision.value.choice !== "deploy") {
      return yield* stop(`未批准部署（已合并 ${merged.length} 个 PR，改动保留）`);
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
      merged: merged.length,
      blocked: blocked.length,
      tickets: results,
      deploy: {
        ran: true,
        output: clip(deployed.stdout.trim() || deployed.stderr.trim() || "(部署命令没有输出)", 2000),
      },
    };
  }),
);
