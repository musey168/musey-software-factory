# 装备清单

## 一、本仓库自带（装完就全有）

| 组件 | 是什么 | 装到哪 | 怎么装 |
|---|---|---|---|
| `workflows/dev-factory.ts` | 主流水线 | `~/.t3/workflows/dev-factory.ts` | `scripts/setup.sh` |
| `builder/`（Musey Builder 插件，69 个技能） | 写手 / 审查者的作业规范 | Codex 插件（`~/.codex/plugins/cache/musey-builder/…`） | `scripts/setup.sh --builder` |
| `skills/planning/`（29 个，默认装 16 个） | 需求访谈、规格、拆单、审查、调研等 | `~/.agents/skills/<name>/` | `scripts/setup.sh --planning` |
| `skills/t3-workflows/` | T3 工作流语法手册 | `~/.agents/skills/t3-workflows/` | `scripts/setup.sh` |
| `skills/musey-factory/` | 启动/查看/审批这套流水线的 skill | `~/.agents/skills/musey-factory/` | `scripts/setup.sh` |
| `skills/memory/mem-search/` | 可选：查跨会话记忆 | `~/.agents/skills/mem-search/` | `scripts/setup.sh --memory` |

## 二、T3 自带（不用装）

| 能力 | 用途 | 状态 |
|---|---|---|
| Workflows | 多阶段、有状态、可恢复、能等人批准的流程 | **主线** |
| Subagents（`delegate_task`） | 一个线程里再派子代理 | 条件 |
| Worktrees | 每个线程独立工作区 | **主线** |
| 权限模式 | Full access / Auto / 仅编辑 / Supervised | **主线**（写手、审查用 Full access） |
| MCP（Settings → MCP） | 给每个线程挂 Context7、Serena | **主线** |
| Issues / PR 工具（`issues.*`、`pullRequests.*`） | 读 issue、等 CI、合并 | **主线** |
| Scheduled tasks | 「到点发一句提示词」 | 不用（用 workflow 代替） |
| T3 Code MCP（`t3 mcp url`） | 让终端里的 Codex 读 T3 项目、开线程、发消息 | 可选 |
| T3 Connect / linked environments | 让另一台常开机器跑线程 | 可选 |
| Browser / Device 面板 | 真开浏览器、真开手机模拟器验证 | 条件 |

## 三、规划技能（`skills/planning/`）

默认装 16 个主线：

| 技能 | 一句话 | 流水线里 |
|---|---|---|
| `setup-factory-skills` | 每个仓库初始化：issue tracker、标签、文档位置 | **主线（每仓库一次）** |
| `grill-me` | 追着你问，把需求问清楚 | **主线（开头）** |
| `grill-with-docs` | 同上，顺手写术语表和 ADR | 条件（术语多时） |
| `grilling` | 上面两个共用的提问法 | 被调用 |
| `to-spec` | 把对话写成规格 → GitHub issue | **主线** |
| `to-tickets` | 把规格拆成一组小 issue（带前置关系） | **主线** |
| `code-review` | 按 Standards / Spec 两轴审 diff | **主线（自动审查）** |
| `triage` | 把杂乱 issue 分诊成五类状态 | 手动 |
| `wayfinder` | 大路线图拆成决策 ticket | 手动 |
| `prototype` | 丢弃式原型验证想法 | 手动 |
| `research` | 针对可靠资料做调研并落成 md | 手动 |
| `domain-modeling` | 术语表 / ADR | 手动（grill-with-docs 会用） |
| `implement` | 按 ticket 实现 | 不用（和 builder 规范重复） |
| `implement-spec` | 按 to-spec 结果实现 | 不用（同上） |
| `ask-factory` | 问「我该用哪个 skill」 | 手动 |
| `handoff` | 把当前对话压成交接文档 | 手动 |

仓库里另外还有 13 个备用（`tdd`、`diagnosing-bugs`、`pr`、`retro`、`improve-codebase-architecture`、`codebase-design`、`teach`、`wizard`、`to-questionnaire`、`wait-what`、`writing-for-agents`、`grill-me` 等），换配置时按需装。

## 四、Musey Builder 插件（`builder/`，69 个技能）

入口是 `musey-builder:builder-mode`，它再路由到其他技能和 playbook。playbook 不是单独 skill，放在 `skills/builder-mode/playbooks/` 里。

### 主线用

| 名字 | 类型 | 用在哪 |
|---|---|---|
| `builder-mode` | skill | 写手/审查线程的工作风格入口 |
| feature / bug-fix / refactoring / investigation | playbook | 写手按任务类型选一个 |
| `opening-a-pr` | playbook | 开 PR 的格式 |
| `deslop` | skill | 提交前清 AI 味 |
| `fix-ci` | skill | CI 红了 |
| `fix-merge-conflicts` | skill | 冲突 |
| `get-pr-comments` | skill | PR 上有评论 |
| `no-comments` | skill | 审查前清理注释噪声（可选） |
| `typescript-best-practices` | skill | 改 `.ts/.tsx` 时自动带上 |

### 条件用

`interrogate`、`blast-radius`、`tdd`、`show-me-your-work`、`make-pr-easy-to-review`、`benchmark-checklist`、`control-ui`、`create-verification-skill`、`maintain-verification-skill`、`unslop`、`technical-writing`。

### 手动/几乎不用

`arena`、`swarm`、`thermo-nuclear-review`、`thermo-nuclear-code-quality-review`、`thermos`、`architect`、`figure-it-out`、`how`、`why`、`teach`、`recall`、`reflect`、`correct`、`ketchup`、`ketchup-video`、`bro`、`reframe`、`sharpen`、`in-your-own-words`、`no-prose`、`statechart`、`create-formal-verification-skill`、`maintain-formal-verification-skill`、`what-did-i-get-done`、`automate-me`、`setup-builder`、`builder-help`，以及 20 多个 `principle-*`（写手按需读）。

playbook 里的 `babysit`（盯 PR）和 `shipping`（收尾合并）是给**人手动**用的；流水线用 T3 的 `pullRequests.wait` + `act` 代替。

## 五、MCP（要单独装）

| 名字 | 给谁用 | 装在哪 | 状态 |
|---|---|---|---|
| `context7` | 写手、审查：查库的最新文档 | `npx -y @upstash/context7-mcp@4.9.20`（配在 T3 Settings → MCP） | 要装 |
| `serena` | 写手：符号、引用、项目结构 | `uv tool install serena-agent`（配在 T3 Settings → MCP） | 可选 |
| `mem-search` | 你：跨会话记忆 | 程序本体单独装，skill 在 `skills/memory/` | 可选 |

## 六、可以不装 / 已关

| 东西 | 为什么 |
|---|---|
| `mem-search` 之外的记忆类 skill | 流水线用不上，还占提示词 |
| Antigravity provider | 已停用（只用 Codex） |
| `implement`、`implement-spec` | 与 builder 写手规范重复 |
| `arena` / `swarm` / `thermos` 等 | 默认不开，需要时手动叫 |
| T3 Scheduled tasks | 用 workflow 的 `ask` + 手动启动代替 |
