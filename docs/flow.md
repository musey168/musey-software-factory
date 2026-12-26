# 完整流程与装备清单

这份文档回答三个问题：中间谁在调度、每一步谁在做、装的装备是不是都用得上。

## 一、先回答两个问题

### 1. 中间的并行由 T3 Workflow 调度，不是 musey-builder

- **T3 Workflow** 负责「同时开几个任务」：每个 ticket 一条独立线程、一个独立工作副本（worktree），再通过并发池限制上限，多出来的排队。
- **Musey Builder（`musey-builder` 插件）** 是给每个负责写代码的线程读的「作业规范 + 质检工具」，它自己不会调度多个 ticket。它自带的 `swarm`（一个任务里开多个代理）和 `arena`（多个候选方案对比）是任务内并行，默认不开，需要时再叫。
- 一个 ticket 内部，写手线程还可以用 T3 的 `delegate_task` 再派子代理，这是第二层并行，但不是必须。

### 2. 装的装备不是全部都会用上

主线固定用一部分，一部分条件触发，一部分只留给你平时手动用。下面有完整清单（第四节）。

## 二、完整流程（从第一句话到部署）

| # | 阶段 | 谁做 | 用什么 | 产出 | 你要管吗 |
|---|---|---|---|---|---|
| 0 | 仓库初始化（每个仓库 1 次） | 普通线程里的 AI | `setup-factory-skills` + `gh` | `docs/agents/*`、`docs/discipline/*`、`AGENTS.md` 一段、GitHub 5 个标签 | 答 1～2 个问题，全选默认 |
| 1 | 聊需求 | 你 + AI | `grill-me`（需要术语表就 `grill-with-docs`） | 说清楚的需求 | 回答 AI 的追问 |
| 2 | 写规格 | AI | `to-spec` | 一个 GitHub issue，自动打 `ready-for-agent` | 瞄一眼，点头 |
| 3 | 拆任务 | AI | `to-tickets` | 一组 GitHub issue，每个写明前置任务 | 看完说「开始」 |
| 4 | 启动流水线 | AI 调 `t3 workflow start` | T3 Workflow（`dev-factory`） | 一个 run | 不用管 |
| 5 | 排队 | Workflow | `within("builders", { limit: 4 })` | 最多 4 个同时，其余 Queued | 不用管 |
| 6 | 写代码 | `agent` 新线程，独立 worktree | `musey-builder:builder-mode` + feature / bug-fix playbook；Context7；Serena；项目测试命令 | 代码 + 测试 + 已开的 PR | 不用管 |
| 7 | 独立审查 | 另一个新 `agent` 线程 | `code-review` + `docs/discipline/` 清单 | PASS / FAIL | 不用管 |
| 8 | 独立验收 | 另一个新 `agent` 线程 | `docs/discipline/definition-of-done.md` + 测试/安全/性能/无障碍清单 | 逐条判定：PASS / FAIL（= 打回） | 不用管 |
| 9 | 返工（自动打回） | 原来的写手线程 | 审查或验收没过 → 按意见改，最多 `maxRework` 轮（默认 2，审查和验收共用） | 新 commit | 不用管 |
| 10 | 等 CI | Workflow | `pullRequests.wait` 等 GitHub 检查 | 绿 / 红 / 超时（红了可让写手修一次） | 不用管 |
| 11 | 自动合并 | Workflow | `pullRequests.act(pr, "merge")` | 已合并 | 不用管 |
| 12 | 验收 / 部署审批 | Workflow | `ask("deploy-approval-1")` → `deploy` / `reject`（必写原因）/ `hold` | 一条带结果的问题 | **你点一下** |
| 13 | 打回重做 | 新 `agent` 线程 + 独立 worktree | 按你写的打回原因返工 → 审查 → CI → 验收 → 合并 → 再问一次（最多 3 轮） | 新 PR | 不用管 |
| 14 | 部署 | Workflow step | 你配置的 `deployCommand` | 上线 | 已批准 |
| 15 | 例外 | Workflow | 标 `blocked`、issue 留言、停下 | 结果里列出、issue 上有原因 | 有空再看 |

## 三、并行具体怎么跑

```
dev-factory workflow（1 条 run 负责一个 spec 的所有 ticket）
│
├─ within("builders", limit 4)   ← 全服务器共享的并发池，最多 4 个
│   ├─ ticket #12 → 写手线程 → 审查 → CI → 验收 → 合并
│   ├─ ticket #13 → 写手线程 → 审查 → CI → 验收 → 合并
│   ├─ ticket #14 → 排队…
│   └─ ticket #15 → 排队…
│
└─ 全部结束后：ask 验收 / 部署
     ├─ deploy → 执行部署命令
     ├─ reject（写原因）→ 新线程按原因重做 → 再走一遍质量门 → 合并 → 再问
     └─ hold → 结束，改动保留
```

- **任务级并行**：T3 Workflow。`maxBuilders: 4` 就是「最多同时 4 个」。这个池子叫 `builders`，服务器上所有 run 共享，再开一条 run 也不会超。
- **前置依赖**：`to-tickets` 拆出来的任务带 blocking edges（前置任务）。这一版 workflow 一次把选中的 issue 全投进池子，**不会**按依赖顺序等待；有强依赖的 ticket 就先别一起选，或者等前一个合并后再起（见 `docs/operations.md` 的「按依赖分批」）。
- **任务内并行**：写手线程可以用 `delegate_task` 再派子代理；默认一个负责人，不强制开。
- **`swarm` / `arena`**：一个任务内多代理探索 / 多候选方案对比，遇到大而模糊的任务才用，默认不启用。

## 四、装备清单

### A. 主线固定使用

| 装备 | 用在哪 |
|---|---|
| T3 Workflows | 整条流水线：排队、并发、重试、暂停、ask |
| T3 `agent` step | 写手线程、审查线程 |
| T3 worktree | 每个 ticket 独立工作区 |
| T3 `within` 并发池 | 限制同时干活的 ticket 数 |
| T3 `ask` / Needs you | 部署审批门 |
| T3 `pullRequests.wait` / `act` | 等 CI、自动合并 |
| T3 `issues.*` | 读 issue、评论、改状态 |
| T3 GitHub 集成 + `gh` | issue、PR、CI、合并 |
| T3 MCP 配置 | 把 Context7、Serena 提供给每个线程 |
| T3 权限模式 | 写手、审查线程用 Full access（不用人批命令），靠 brief 约束审查者只读 |
| `setup-factory-skills` | 每个仓库一次 |
| `grill-me` / `to-spec` / `to-tickets` | 开头 |
| `code-review` | 自动审查 |
| `docs/discipline/`（工程纪律） | 写手收尾按 DoD 自查；审查和验收按清单逐条判定 |
| `musey-builder:builder-mode` | 写手和审查线程的工作规范入口 |
| `musey-builder` feature / bug-fix playbook | 写手怎么调研、改代码、验证、开 PR |
| `musey-builder` `deslop` | 写手提交前清理 AI 味代码 |
| `musey-builder` opening-a-pr playbook | PR 标题、正文模板 |
| Context7 MCP | 写手/审查查库文档 |
| Serena MCP | 写手查符号、调用关系（大仓库用得上） |

### B. 条件触发使用

| 装备 | 什么时候用 |
|---|---|
| `musey-builder` `fix-ci` | CI 红了，修 CI（workflow 会叫写手用） |
| `musey-builder` `fix-merge-conflicts` | 合并冲突 |
| `musey-builder` `get-pr-comments` | PR 上有评论要处理 |
| `musey-builder` `interrogate` | 高风险/有争议的改动，加一轮对抗审查 |
| `musey-builder` `blast-radius` | 改公共代码前看影响面 |
| `musey-builder` `tdd` | bug 修复或明确的回归测试 |
| T3 浏览器 / 截图 | UI 改动要真跑一遍 |
| `ego-browser` | 同上，备选浏览器工具 |
| `musey-builder` `show-me-your-work` | 长任务留一份决策日志（可选） |
| `mem-search` | 开头/排查时查历史决定（可选） |
| T3 `delegate_task` 子代理 | 写手内部拆小任务、审查并行 |

### C. 本次流水线基本用不上（保留给你手动用）

| 装备 | 原因 |
|---|---|
| `musey-builder` `arena`、`swarm` | 只有方案不确定或需要大批量并行时才用 |
| `musey-builder` `thermo-nuclear-review`、`thermos` | 手动深度审计用 |
| `musey-builder` `babysit`、`shipping`（playbook） | 给人手动盯 PR/手动合并用；自动流水线里用 `pullRequests.wait` + `act` 代替 |
| `musey-builder` `architect`、`figure-it-out`、`how`、`why`、`teach`、`recall`、`reflect`、`correct`、`ketchup` 等 | 平时交互用的，不是流程必需 |
| `implement`、`implement-spec` | 和 musey-builder 写手规范重复，二选一，我们用 musey-builder 那套 |
| `triage` | 只有处理外面来的杂乱 issue 才用 |
| `wayfinder`、`prototype`、`research` | 大路线图 / 原型 / 调研，按需 |
| `ask-factory`、`handoff`、`domain-modeling` | 手动辅助；`domain-modeling` 会被 `grill-with-docs` 用到 |
| T3 Scheduled tasks | 用 workflow 代替，不需要定时任务 |
| T3 Connect / linked environments | 想让另一台常开机器跑时再用 |
| T3 Device 面板 | 只有要测手机 App 才用 |

## 五、现在的状态

已就绪：

- T3 Code 0.1.18，Workflows 已开（Settings → Labs → Workflows）
- `~/.t3/workflows/dev-factory.ts`
- `t3-workflows` skill、`musey-factory` skill
- 规划技能 16 个（`~/.agents/skills/`）
- `musey-builder` 插件（69 个技能）
- Context7 MCP、Serena MCP
- `mem-search`（可选）
- GitHub 已登录（`gh auth status`）

真实跑通过一次之后，结果记在 `docs/verification.md`。

你自己要准备的：一个真实仓库、它的测试命令、它的部署命令（没有就留空，流程只报告不部署）。
