# 真实跑通记录

2026-12-26 用测试仓库 `musey-factory-demo` 从零跑了一遍完整流程：建仓库 → 初始化技能 → 写 spec → 拆 ticket → workflow 并行写代码 → 独立审查 → CI → 自动合并 → 人工批准部署。3 个 ticket 全部合并，部署命令执行成功。

| 项 | 值 |
|---|---|
| 测试仓库 | https://github.com/musey168/musey-factory-demo |
| 本地路径 | `/Users/csb/Desktop/musey-factory-demo` |
| workflow | `dev-factory`（version 1），`~/.t3/workflows/dev-factory.ts` |
| run id | `1071ff4f7fa52a14e54704bec57d8e3f` |
| 起止时间 | 2026-12-26 20:43:42 → 20:47:55（北京时间，约 4 分 13 秒） |
| 结果 | 3 个 ticket 已合并，0 个 blocked，`deploy` 人工批准后部署成功 |

## 每一步的证据

| # | 阶段 | 结果 | 证据 |
|---|---|---|---|
| 0 | 建仓库 | 公开仓库，Node ESM + `node:test`，`npm test` 22 个用例，`npm run deploy` 写本地 marker | 初始 commit `0d05421` |
| 1 | 仓库初始化 | `setup-factory-skills` 在 T3 线程里跑，生成 `docs/agents/*`、更新 `AGENTS.md` | commit `c001df2` |
| 2 | 写 spec | 父 issue 保持 open，标 `ready-for-human` | https://github.com/musey168/musey-factory-demo/issues/1 |
| 3 | 拆 ticket | 3 个 issue，都带 `ready-for-agent`，互不依赖 | #2 normalizeSpaces、#3 truncateText、#4 countWords |
| 4 | 启动流水线 | `t3 workflow start dev-factory --key ... --input '{...}'` | run `1071ff4f7fa52a14e54704bec57d8e3f` |
| 5 | 并行写代码 | 3 个写手线程同时启动（`build-2`、`build-3`、`build-4`），各自独立 worktree，模型为项目默认（codex） | T3 线程列表 |
| 6 | 独立审查 | 每个 ticket 一个新审查线程（`review-<key>-1`），3 个都 PASS | run 结果里每个 ticket 的 `summary` |
| 7 | PR + CI | 3 个 PR 各自开了 GitHub Actions `test` 检查，全部通过 | PR #5 / #6 / #7 |
| 8 | 自动合并 | workflow 调 `pullRequests.act(pr, "merge")` 合并，无需人工 review | 合并提交见下表 |
| 9 | 验收门 | 全部合并后停在 `deploy-approval`，`t3 workflow questions` 显示 `deploy` / `hold` | run 状态 `paused` |
| 10 | 批准部署 | `t3 workflow signal '{"choice":"deploy"}' --run ... --wait deploy-approval` | run 状态 `completed`，`deploy.ran = true` |
| 11 | 部署 | 在 demo 仓库根目录跑 `npm run deploy`，只写 `.factory/deploy-marker.json`（`target: demo-local`） | marker 从 `0d05421` 更新为 `c7cd4a0` |

## 三个 PR

| ticket | PR | 合并提交 |
|---|---|---|
| #2 normalizeSpaces | https://github.com/musey168/musey-factory-demo/pull/7 | `c7cd4a05450147f551579d3e8f28e06e26d3e6f6` |
| #3 truncateText | https://github.com/musey168/musey-factory-demo/pull/6 | `cdfa760a62a6b3da9d0bd0693a00e3b196b9870b` |
| #4 countWords | https://github.com/musey168/musey-factory-demo/pull/5 | `6ecb671c878f6c357d18becc9a87483ef04ff597` |

合并后本地 `npm test`：22 / 22 通过，0 失败。

## 试跑暴露的问题

### 1. workflow 加载报错（已修）

第一次 `t3 workflow start` 报「no workflows defined」。T3 日志里的真实原因是加载 `dev-factory.ts` 时抛错：

```
Cannot read properties of undefined (reading 'Struct')
```

根因：`Schema`、`Effect`、`Option`、`Schedule` 是 T3 workflow 运行时提供的全局对象，不在 `T3` 对象上，从 `T3` 解构会拿到 `undefined`。删掉这 4 行解构后正常加载。

### 2. 合并步骤被中断后自动重试成功（符合预期）

`merge-4`、`merge-3` 各有一次 `InterruptError`（GitHub GraphQL 合并请求被打断），`step.try` 的自动重试把同一操作重跑成功，PR 正常合并。说明重试配置是有效的。

### 3. 未在 workflow 里实现依赖排序（已知限制）

这次 3 个 ticket 互不依赖，验证的是「任务级并行」。`to-tickets` 拆出来的 blocking edges 目前不会被 workflow 读取，workflow 没有依赖图。有前置关系的 ticket 要分批跑，见 `docs/operations.md` 的「按依赖分批」。

### 4. 部署是 demo 本地模拟

`npm run deploy` 只写 demo 仓库里的 `.factory/deploy-marker.json`，没有推到任何服务器或生产环境。真实项目把 `deployCommand` 换成自己的部署命令即可。

## 怎么复现

```bash
# 1. 装好 T3 + Workflows 开关 + 本仓库
bash scripts/setup.sh
bash scripts/doctor.sh

# 2. 目标仓库初始化（T3 线程里执行 setup-factory-skills）
# 3. 用 to-spec / to-tickets 生成 ready-for-agent 的 issue
# 4. 启动 workflow
t3 workflow start dev-factory \
  --key "run-$(date +%s)" \
  --input '{"project":"<项目路径>","label":"ready-for-agent","maxBuilders":4}'

# 5. 看状态、回答部署门
t3 workflow list --json
t3 workflow questions --json
t3 workflow signal '{"choice":"deploy"}' --run <runId> --wait deploy-approval-1
```

## 第二轮：验收 + 打回 + 代码门（workflow v2）

2026-12-26 20:58–21:09 用同样的小仓库验证了 v2 新增的三件事：独立验收、部署审批打回自动返工、代码门（PR 合规 + `testCommand` 真跑测试）。

### 验收 + 打回（run `f4c8d382f943549a1c71947f27c4c39f`）

| 步骤 | 结果 |
|---|---|
| issue #8 `repeatText` | 写手 → PR #9 → `t-8-pr-check` → 审查 → CI → `t-8-accept-1` → 合并 `ba324ff` |
| 停在 `deploy-approval-1` | 我发 `reject`，原因：结果超过 10000 字符要抛 `RangeError` 并补测试 |
| `reject-fix-1` | 新线程从 `origin/main` 开 worktree，按原因改完开 PR #10 |
| 返工质量门 | `r1-review-1` → `r1-ci-1-1` → `r1-accept-1` 全通过 → 自动合并 `2e278d0` |
| 再问一次 | `deploy-approval-2` → `deploy` → 执行 `npm run deploy` → run `completed` |
| 报告 | `merged: 2`、`rejections: 1`、`deploy.ran: true` |

对比状态机（`docs/discipline/flow-standard.md`）：`awaiting_decision` 打回 → 回 `doing` → 再走 `reviewing` → 合并，这就是「打回 → 回到进行中」。

### 代码门（run `6c2d9837c81f486066e9a52a710f5ac5`）

issue #11 `padStart`，启动参数带 `testCommand: "npm test"`：

| 步骤 | 结果 |
|---|---|
| `build-11` → PR #12 | 写手交回 |
| `t-11-pr-check` | 代码检查 PR 不是 draft、OPEN、正文带 `Closes <issue>` → 通过 |
| `t-11-review-1` → `t-11-ci-1-1` | 审查 PASS、CI 绿 |
| `t-11-verify-1` | 临时 worktree 检出 PR 分支并真跑 `npm test` → 通过 |
| `t-11-accept-1` → 合并 | 验收 PASS → 合并 `ab8e84f` |
| `deploy-approval-1` → `hold` | `stopped`，改动保留（这单只为验证代码门，没配 `deployCommand`） |

合并后本地 `npm test`：36 / 36 通过，0 失败。

### 这一轮修掉的问题

- 打回后的审查 / 验收说明里没有打回原因 → `qualityGate` 增加 `context` 参数，把「打回原因 + 上一批 PR」带进 `reviewBrief` / `acceptBrief`。否则打回后的验收会不知道标准是什么。
- 写手的 `testsPassed: true` 是自报 → 加 `testCommand` 代码门，在 workflow 里真跑测试；PR 合规也改成代码检查而不是靠 brief 里的叮嘱。
