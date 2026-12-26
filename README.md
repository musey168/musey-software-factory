# Musey Software Factory

在 T3 Code 上运行的开发流水线：把 GitHub issue 交给相互隔离的代理线程去实现、审查、验收和合并，部署前停下来等人工批准。

![架构图](docs/architecture.svg)

## 工作方式

一条 issue 依次经过：

1. **规划**（普通会话）：`grill-me` 问清需求 → `to-spec` 写成 GitHub issue → `to-tickets` 拆成若干带 `ready-for-agent` 标签的小 issue。
2. **调度**：`t3 workflow start dev-factory` 选出 issue，放进并发池（默认最多 4 个），每个 issue 各占一条写手线程和一个独立 worktree。
3. **写手**：按 `musey-builder` 规范调研、改代码、跑测试、开 PR（正文含 `Closes <issue>`）。
4. **独立审查**：新线程用 `code-review` 审 PR，按 Spec（是否满足需求）和 Standards（是否违反仓库规范）两轴、五个维度（正确、可读、架构、安全、性能）给 PASS / FAIL。
5. **代码门**：检查 PR 是否合规（非 draft、OPEN、正文含 `Closes <issue>`）→ 等 GitHub CI（红了让写手修一次）→ 若配置了 `testCommand`，在临时 worktree 里检出 PR 分支真跑一遍测试。
6. **独立验收**：另一个新线程逐条对照 issue 的验收标准、`docs/discipline/definition-of-done.md` 和对应检查清单判定；未满足或未验证就判 FAIL。
7. **自动合并**：审查、CI、验收全部通过后，按 `mergeMethod` 合并 PR。
8. **部署审批**：全部 ticket 跑完，workflow 发出 `deploy-approval-N` 问题：`deploy` / `reject` / `hold`。`reject` 必须写原因，会从最新主干开新 worktree 返工、重走 3–7 步后再次询问（最多 3 轮）；`deploy` 执行 `deployCommand`；`hold` 停止并保留已合并的改动。

审查、CI、本地测试、验收任一判 FAIL 都会打回原写手线程重做，共用 `maxRework` 轮预算（默认 2 轮）。预算用完仍不通过，或 PR 不合规、合并失败的 ticket 标为 `blocked` 并在 issue 上留言，其他 ticket 继续。

## 状态图

![一条 ticket 的状态图](docs/ticket-states.svg)

实线是主链路，红色虚线是打回和阻塞的去处。

## 环境要求

- macOS 或 Linux
- Node.js 20+（实测 24）
- T3 Code 0.1.18+，并在 Settings → Labs 打开 Workflows
- `git`、`gh`（已 `gh auth login`）、`codex` CLI

## 安装

```bash
git clone https://github.com/musey168/musey-software-factory.git
cd musey-software-factory
bash scripts/setup.sh
bash scripts/doctor.sh
```

`setup.sh` 只安装本仓库内的文件：`t3-workflows`、`musey-factory` 两个技能，16 个规划技能（`--planning-all` 装全部 27 个），`musey-builder` 插件，`dev-factory` workflow，并把 Context7 / Serena 合并进 T3 设置。可用 `--skills`、`--planning`、`--planning-all`、`--builder`、`--workflow`、`--t3`、`--memory` 分别安装。详见 [docs/setup.md](docs/setup.md)。

## 使用

### 准备目标仓库（每个仓库一次）

1. 默认分支为 `main`，GitHub Actions 在 PR 上运行测试。
2. 创建标签 `ready-for-agent`（以及 `blocked` 等）。
3. 分支保护把 CI 设为必需检查，不要要求人工 review。
4. `t3 project add /path/to/repo`
5. 在 T3 里对该仓库的普通线程说：「用 setup-factory-skills 初始化这个仓库」。

### 启动流水线

```bash
t3 workflow start dev-factory \
  --input '{"project":"/path/to/repo","maxBuilders":4,"testCommand":"npm test","deployCommand":"npm run deploy"}' \
  --key spec-001
```

`--input` 字段：

| 字段 | 默认值 | 说明 |
|---|---|---|
| `project` | 必填 | 本地仓库路径 |
| `maxBuilders` | `4` | 并发写手上限（1–8） |
| `tickets` | 无 | 要跑的 issue 列表（`url`、`#123` 或 `123`）；不传则取所有带 `label` 的 open issue |
| `label` | `ready-for-agent` | 选 issue 用的标签 |
| `maxRework` | `2` | 审查 / 验收不通过时的返工轮数（0–5） |
| `mergeMethod` | `squash` | 合并方式：`squash`、`merge`、`rebase` |
| `baseBranch` | `main` | 基准分支，worktree 从 `origin/<baseBranch>` 创建 |
| `ciTimeout` | `2 hours` | 等 CI 的超时时间 |
| `ticketTimeout` | `90 minutes` | 单个 ticket 的代理超时时间 |
| `testCommand` | 无 | 在 PR 分支上真跑的测试命令 |
| `deployCommand` | 无 | 批准部署后执行的命令；不填则只报告不部署 |
| `deployCwd` | `project` | 部署命令的工作目录 |

### 查看进度与审批

```bash
t3 workflow list                     # 列出 run
t3 workflow show <run-id>            # 每一步的状态
t3 workflow questions                # 等你回答的问题

t3 workflow signal '{"choice":"deploy"}' --run <run-id> --wait deploy-approval-1
t3 workflow signal '{"choice":"reject","reason":"<哪条没过、为什么>"}' --run <run-id> --wait deploy-approval-1
t3 workflow signal '{"choice":"hold"}' --run <run-id> --wait deploy-approval-1
```

打回后会再次询问，问题名依次为 `deploy-approval-2`、`deploy-approval-3`。

## 仓库结构

| 路径 | 内容 |
|---|---|
| `workflows/dev-factory.ts` | 主 workflow，安装到 `~/.t3/workflows/` |
| `builder/` | `musey-builder` Codex 插件：69 个技能、角色定义、模型表 |
| `skills/planning/` | 27 个规划技能（默认安装 16 个） |
| `skills/t3-workflows/` | 编写 T3 workflow 的语法手册 |
| `skills/musey-factory/` | 在 T3 里启动、查看、审批、重跑的技能 |
| `skills/memory/` | 可选：`mem-search` 查询技能 |
| `docs/discipline/` | 工程纪律：铁律、完成定义、测试 / 安全 / 性能 / 无障碍清单、契约模板、流程映射 |
| `docs/` | 流程、架构、装备、安装、用法、运维、验证文档，以及 T3 官方文档副本（`docs/t3/`） |
| `config/` | T3 设置样例、MCP 配置、模型表模板、GitHub 标签与分支保护说明 |
| `scripts/` | `setup.sh` 安装，`doctor.sh` 自检 |
| `licenses/` | 第三方许可证与声明 |

## 文档

| 文档 | 内容 |
|---|---|
| [docs/flow.md](docs/flow.md) | 完整流程、并行模型、装备的三档用法（主线 / 条件 / 手动） |
| [docs/architecture.md](docs/architecture.md) | 五层职责与一条 ticket 的完整步骤 |
| [docs/inventory.md](docs/inventory.md) | 所有装备：装在哪、用在哪 |
| [docs/setup.md](docs/setup.md) | 从零安装 |
| [docs/usage.md](docs/usage.md) | 日常说法与操作 |
| [docs/operations.md](docs/operations.md) | 并发、卡住、恢复、取消 |
| [docs/verification.md](docs/verification.md) | 真实验证记录（run ID、PR、提交） |

## 验证

2026-12-26 在测试仓库 [musey-factory-demo](https://github.com/musey168/musey-factory-demo) 上跑通三轮：

- 3 个 ticket 并行实现、审查、合并，人工批准后执行部署。
- 验收后打回一次：按原因新开线程返工，重新走审查 / CI / 验收 / 合并，再次询问后部署成功（`merged: 2`，`rejections: 1`）。
- 带 `testCommand` 的代码门：PR 合规 → 审查 → CI → 本地真跑测试 → 验收 → 合并，最后选 `hold` 停止。

每轮每一步的状态与证据见 [docs/verification.md](docs/verification.md)。

## 已知限制

- 并行 PR 修改同一文件时，后合并的会失败并被标为 `blocked`；workflow 不做自动 rebase，也不读取 issue 之间的依赖关系。有前置依赖的 ticket 用 `tickets` 分批跑。
- Workflows 是 T3 Code 的 Labs 功能，只在运行它的机器在线时推进。

## 许可证

本仓库自己的内容使用 MIT 许可证，见 [LICENSE](LICENSE)。第三方组件的许可证见 [licenses/README.md](licenses/README.md)。
