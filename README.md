# Musey Software Factory

跑在 T3 Code 上的一套「软件工厂」：你只负责开头聊需求、最后验收，中间从 issue 到 PR 到合并全自动跑完，部署前停下来等你点一下。

```
你 + AI（规划技能）                  T3 Workflow（dev-factory）                   你要管吗
──────────────────────               ───────────────────────────────────           ────────
setup-factory-skills          →      select tickets (label: ready-for-agent)       不用
grill-me → to-spec → to-tickets →    within("builders", limit 4) → 写手线程(独立 worktree)
你确认一次                    →      独立审查线程 (code-review) → 独立验收 (DoD+清单)  不用
                              →      审查 / 验收不过 → 自动打回写手 最多 2 轮            不用
                              →      等 CI → 自动合并                                不用
                              →      ask「部署 / 打回 / 先不动」                       ★ 你点一下
                              →      部署命令（可选）                                已批准
```

## 三句话说完

- **开工前**：在普通线程里用规划技能把需求聊清楚，拆成 GitHub issue，打上 `ready-for-agent` 标签。
- **中间**：`t3 workflow start dev-factory` 启动流水线。T3 Workflow 负责排队和并发（默认最多 4 个），每个 ticket 一个独立工作树里的写手线程，写完有独立审查线程、独立验收线程（对照验收标准 + 工程纪律清单，不过自动打回写手），CI 过了自动合并。`musey-builder` 是写手和审查者用的作业规范。
- **收尾**：所有 ticket 跑完后，流程会问你「部署 / 打回 / 先不动」。点 `deploy` 才执行部署命令；点 `reject` 并写清哪条没过，会自动开线程重做、重审、重新合并再问一次；点 `hold` 或不管它，改动保留但不部署。

## 仓库里有什么

| 路径 | 是什么 |
|---|---|
| `workflows/dev-factory.ts` | 主 workflow。复制到 `~/.t3/workflows/` 就能用（`setup.sh` 会做） |
| `builder/` | **Musey Builder** 插件：69 个施工/审查技能 + 角色定义 + 模型档位。本地 marketplace，`codex plugin add` 从这里装 |
| `skills/planning/` | 29 个规划技能（需求访谈、规格、拆单、审查、调研…），默认装 16 个主线 |
| `skills/t3-workflows/` | T3 工作流语法手册：写/改 workflow 时给 AI 看 |
| `skills/musey-factory/` | 让任何 T3 线程知道怎么启动、看进度、回答审批、重跑 card |
| `skills/memory/` | 可选：跨会话记忆查询技能 `mem-search` |
| `docs/flow.md` | 完整流程 + 装备清单（主线 / 条件 / 手动三档） |
| `docs/discipline/` | 工程纪律：工程铁律、完成定义（DoD）、测试/安全/性能/无障碍审查清单、跨阶段契约模板 |
| `docs/architecture.md` | 每一层负责什么、并行有哪几层、人在哪里介入 |
| `docs/inventory.md` | 所有装备：名字、版本、装在哪、用在哪 |
| `docs/setup.md` | 新机器从零装好 |
| `docs/usage.md` | 日常你只需要说的几句话 |
| `docs/operations.md` | 改并发、卡住了怎么办、恢复/取消/改流程 |
| `docs/verification.md` | 真实跑通一次后的记录（PR、CI、合并、部署） |
| `docs/t3/` | T3 Code 官方用户文档（workflows、subagents、tools…） |
| `config/` | T3 设置样例、MCP 配置、模型表、GitHub 标签与分支保护、记忆技能精简清单 |
| `licenses/` | 第三方许可证与声明 |
| `scripts/setup.sh` / `scripts/doctor.sh` | 安装 + 自检 |

所有安装内容都在这个仓库里。`setup.sh` 只复制本地文件、注册本地插件源，不拉任何上游仓库。

## 快速开始

```bash
git clone https://github.com/musey168/musey-software-factory.git
cd musey-software-factory
bash scripts/setup.sh        # 装 skills、装 musey-builder 插件、装 workflow
bash scripts/doctor.sh       # 自检

t3 workflow start dev-factory \
  --input '{"project":"/path/to/your-repo","maxBuilders":4}' \
  --key my-first-run
```

完整步骤见 [docs/setup.md](docs/setup.md)，日常用法见 [docs/usage.md](docs/usage.md)。

## 许可证

本仓库自己的内容用 MIT，见 [LICENSE](LICENSE)。第三方组件的许可证在 [licenses/](licenses/README.md)。
