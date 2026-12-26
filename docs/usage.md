# 日常怎么用

你只需要说几句话，其余交给 AI 和 workflow。

## 每个新仓库第一次：初始化

在 T3 里对该仓库开一个普通线程，说：

> 这是新仓库。用 setup-factory-skills 初始化一下：issue tracker 用 GitHub，标签用默认那几个，其他都选推荐项。

它会在仓库里写 `docs/agents/*`、在 `AGENTS.md` 加一段、在 GitHub 建好标签。

## 做需求：聊 → 规格 → 拆单

**第一步，聊清楚。** 新线程里说：

> 用 grill-me，我想做 <你要的东西>。一次问一个，问到我说明白为止。

（如果术语多，用 `grill-with-docs`，它会顺手写术语表和 ADR。）

**第二步，写规格。**

> 用 to-spec，把刚才聊的写成规格，发成 GitHub issue，打 ready-for-agent。

**第三步，拆任务。**

> 用 to-tickets，把这个规格拆成几个小 issue，每个写清前置关系，都打 ready-for-agent。

看完 issue 后，你说一句「开始」。

**第四步，启动流水线。** 可以直接自己跑，也可以让 AI 跑：

```bash
t3 workflow start dev-factory \
  --input '{"project":"/path/to/repo","maxBuilders":4}' \
  --key spec-001
```

或对 AI 说：

> 启动 dev-factory，把 ready-for-agent 的 issue 都跑了，最多 4 个同时。

（`--key` 自己起，同 key 再跑一次不会重复开新的 run。）

## 过程中：你要看的

```bash
t3 workflow list                 # 有哪些 run，跑到哪了
t3 workflow show <run-id>        # 每一步的状态
t3 workflow questions            # 有没有等你点的事
```

想看代码就用 PR 链接（在最后的结果里），或者打开 T3 的线程列表。

## 收尾：验收 + 部署

所有 ticket 跑完，流程会停在一个问题前：

```
验收：3/3 个 PR 已合并，0 个卡住。现在部署吗？  [deploy] [hold]
```

在 T3 的 Needs you 里点，或者命令行：

```bash
t3 workflow signal '{"choice":"deploy"}' --run <run-id> --wait deploy-approval
# 或
t3 workflow signal '{"choice":"hold"}' --run <run-id> --wait deploy-approval
```

- `deploy`：执行你在启动时给的 `deployCommand`（没配就只报告不部署）。
- `hold`：不部署，已合并的代码保留。

## 有 ticket 被卡住

流程不会停在那里干等：卡住的 ticket 会 `blocked`，并在 issue 上留一条评论说明在哪个阶段、为什么。其它 ticket 继续跑。

处理完（比如自己改了 issue、或手动修了 CI 的毛病）之后，只重跑这个 issue：

```bash
t3 workflow start dev-factory \
  --input '{"project":"/path/to/repo","tickets":["https://github.com/<you>/<repo>/issues/12"]}' \
  --key retry-issue-12
```

## 常用输入

| 字段 | 默认 | 说明 |
|---|---|---|
| `project` | 必填 | 仓库路径或 T3 项目 id |
| `label` | `ready-for-agent` | 选哪些 issue |
| `tickets` | 无 | 只跑指定的（url / `#12` / `12`） |
| `maxBuilders` | 4 | 最多几个 ticket 同时写（1–8） |
| `maxRework` | 2 | 审查不过最多返工几轮 |
| `mergeMethod` | `squash` | squash / merge / rebase |
| `baseBranch` | `main` | worktree 从 `origin/<baseBranch>` 开 |
| `ciTimeout` | `2 hours` | 等 CI 的超时 |
| `ticketTimeout` | `90 minutes` | 单个写手/审查线程超时 |
| `deployCommand` | 无 | 人批准后执行的命令（`sh -c`，cwd=项目根或 `deployCwd`） |
| `deployCwd` | 项目根 | 部署命令的工作目录 |

## 第一次跑通（推荐顺序）

1. 拿一个小仓库（能跑 `npm test`、有 GitHub Actions）走一遍上面 4 步。
2. 先用 1 个 ticket 跑（`tickets: [...]`），确认 写手 → 审查 → CI → 合并 → 部署 都对。
3. 再开 3 个独立小 ticket，`maxBuilders: 4`，确认并发和排队正常。
4. 都顺了，再上真项目。
