# 操作：并发、卡住、恢复、改流程

## 调并发

- **单次改**：启动时传 `maxBuilders`（1–8，默认 4）。
- **改默认**：改 `~/.t3/workflows/dev-factory.ts` 里 `clampInt(payload.maxBuilders, 4, 1, 8)` 的 4。
- **想临时降并发**：把正在跑的 run 取消（`t3 workflow cancel <run>`），等手头的线程结束，再以新并发启动。
- `builders` 池是**服务器全局**的：同一时间所有 `dev-factory` run 共享它。
- 改已经跑过的 workflow 文件要**升 version**（现在是 `version: 2`），不要动还有未完成 run 的旧 version 的步骤名。

## 看状态

```bash
t3 workflow list                                   # 所有 run（--status paused 可筛）
t3 workflow show <run-id>                          # 每一步：done / waiting / failed / queued
t3 workflow show <run-id> --json                   # 机器可读
t3 workflow questions                              # 等你回答的问题（部署审批）
t3 workflow signal '{"choice":"deploy"}' --run <run-id> --wait deploy-approval-1
t3 workflow signal '{"choice":"reject","reason":"<哪条没过>"}' --run <run-id> --wait deploy-approval-1
t3 workflow withdraw --run <run-id> --wait deploy-approval-1   # 当没问过，run 继续（等于超时）
```

问题名带轮次：第一次是 `deploy-approval-1`，打回重做后再问是 `deploy-approval-2`。用 `t3 workflow questions --json` 看当前叫什么。

run 的状态：`running`、`waiting`（等 agent / 等 CI / 等问题）、`paused`（某一步失败）、`completed`、`stopped`、`skipped`、`cancelled`。

## 卡住了

### 某个 ticket 被 blocked

run 不会停。去对应 issue 看评论，里面写了阶段（build / review / accept / ci / merge）和原因。

常见处理：

| 评论里写的 | 怎么办 |
|---|---|
| build 没交出结果 | 打开那条线程看它卡在哪；把 issue 写具体一点；重跑这个 issue |
| 审查 N 轮没过 / 验收没过 | 看 findings；自己改 issue 或代码；重跑（审查和验收共用 `maxRework` 轮预算，默认 3 轮） |
| CI 红了 | 本地 `npm test` 复现，修好 `main` 后重跑 |
| CI 超时 | 看 Actions 是否排队太久；把 `ciTimeout` 调大再跑 |
| 合并失败 | 多半是冲突或分支保护；手动解决冲突/改设置后重跑 |

### 部署审批点了 reject（打回）

workflow 会开一个新线程（独立 worktree，从 `origin/main` 开）按你写的原因改，然后重走 审查 → CI → 验收 → 合并，再问一次 `deploy-approval-2`。最多打回 3 轮，再来就 `stopped` 并写清原因。

打回途中失败（线程没交出结果、验收没过、CI 红、合并失败）时，run 变成 `stopped`，`t3 workflow show <run-id>` 里有原因；改好后重新 `t3 workflow start` 即可。

重跑只跑某个 issue：

```bash
t3 workflow start dev-factory --input '{"project":"/repo","tickets":["#12"]}' --key retry-12-2
```

### 整个 run 停在 paused

某个 `step` 失败了（不是 `agent`）。`t3 workflow show` 会写哪一步。修好原因后：

```bash
t3 workflow resume <run-id>
```

（`agent` 失败不会走到这里——我们用 `agent.try` 把它变成了 `blocked`。）

### 想取消

```bash
t3 workflow cancel <run-id> --reason '不做了'
```

已开出去的写手线程和 PR 不会被删，需要自己关 PR 或删分支。

## 依赖：按依赖分批

workflow 本身不按 `to-tickets` 的前置关系排队（它没有依赖图）。两个办法：

1. 有前置关系的 ticket 别一起选：先跑 A，A 合并后再跑 B。
2. 或者只给「没有前置」的那批启动，等合并后，再启下一批。

把前置关系写进 issue 的正文，写手会看到（`gh issue view` 带 comments）。

## 谁在跑

- 跑在**开了 T3 服务的那台机器**上；Mac 合盖/关机，workflow 停住等你回来（重启后从断点接着走）。
- workflow 里的线程是普通 T3 线程，会出现在 T3 的线程列表里（标题带 `写手 #12 ...` / `审查 #12 R1`）。
- 线程用的模型 = 项目的默认模型（想换就在 T3 Settings 里改项目默认）。
- `musey-builder` 自己派子代理时的模型，看 `~/.config/musey-builder/models.md`。

## 修改 workflow

1. 改 `~/.t3/workflows/dev-factory.ts`（或者改仓库里的，再 `cp` 过去）。
2. 如果还有未完成的 run：复制一份定义并把 `version` 加 1，旧 version 留到旧 run 跑完。
3. 每条 `step` / `agent` / `ask` / `wait` 的名字在一次 run 里必须唯一——循环里要带序号（`review-${k}-${round}`）。
4. 改完看 Workflows 页面：定义加载失败会显示原因，旧版本继续跑。

## 常见问题

**Q：workflow 文件没生效？**
看文件名：只能用字母、数字、`-`、`_`、`.`；以点开头的文件/文件夹会被忽略。再看 Workflows 页面的加载错误。

**Q：`t3 workflow start` 说 workflow 不存在？**
Workflows 开关没开（Settings → Labs），或文件语法/加载报错，或文件名不对。

**Q：自动合并被 GitHub 拒了？**
分支保护要求人工 review、或开了 required reviewers；把「必须人工 review」关掉，只保留 CI 必需检查。

**Q：我可以只要「开了 PR 就停」吗？**
现在这一版默认自动合并。想要人工合并的版本，把 `merge-${k}` 那一步删掉、改成停在 `ask` 即可。

**Q：为什么审查线程也是 Full access？**
因为 T3 的权限模式里没有「只读」，审查线程要跑 `gh pr diff`、`git` 等命令，如果开 Supervised 会停下来等人批。所以用 Full access + brief 里写死「只审查、不改文件、不 push」。
