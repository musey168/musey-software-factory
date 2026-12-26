# 研发交付 · 标准版（Multica 状态机 v2.2，2026-12-24）

这张图是 Multica 里「研发交付 · 标准版」的状态机。改状态 = 交接；实现 ↔ 审查由 Engineer / Reviewer 直接接力，不经过队长。

## 主链路（单个任务：子单 / 小需求）

```
to_solve 待解 ──Lead 推入（小需求直进）──▶ doing 进行中 ──完成·自测+PR 已开──▶ reviewing 审查中
                                                ▲                                   │
                                                │ 不通过 · 退回「进行中」               │ 通过 · 交付或门槛
                                                └───────────────────────────────────┤
                                                                                     ▼
                                                                        awaiting_decision 待你决策
                                                                          （Spec 验收包 → question card）
                                                                                     │ 最终交付通过自动续跑
                                                                                     ▼
done 已完成 ◀──合入 + 验证通过── ready_to_merge 待合入 ◀───────────────────────────────┘
   ▲
   ├─ 中间 stage 通过 → 直接「已完成」（不 @Musey）
   └─ 决策门槛通过 → 直接「已完成」（Lead 接着推下一 stage）

blocked 阻塞（Lead 分诊：卡点 · 找谁解）
  ├─ 遇到外部阻塞 → 进阻塞；解除 → 回「进行中」
  ├─ 需要人 → @Musey 等拍板
  └─ 确认废弃 → 已取消
```

## 各角色

| 状态 | 负责人 | 做什么 |
|---|---|---|
| `todo` 待解 | Spec 建单 · stage 队列 | 没列进 stage 的子单不指派；前一个 stage 全部完成后，由 Lead 把下一个 stage 移入「进行中」，一次只跑一个 |
| `doing` 进行中 | Engineer | 实现、测试、开 PR，对照 DoD |
| `reviewing` 审查中 | Reviewer | 五轴审查 · DoD / 清单 / 契约 |
| `awaiting_decision` 待你决策 | Spec | 验收包 → question card → 门槛 / 交付 |
| `ready_to_merge` 待合入 | Engineer | 合入 PR、部署复核 |
| `done` 已完成 | — | 中间 stage / 门槛 / 最终交付 |
| `blocked` 阻塞 | Lead | 分诊：卡点、找谁解 |
| `coordinating` 协调中 | Lead | 父单 / 阶段协调（父单专用） |

## 质量标准差 · 工程纪律

| 项 | 要求 |
|---|---|
| DoD | 每单收尾逐条自查，证据写进评论（见 `definition-of-done.md`） |
| 五轴 | 正确 / 可读 / 架构 / 安全 / 性能 |
| 清单 | 安全 / 测试 / 性能 / 无障碍（见 `review-*.md`） |
| 契约 | 《跨阶段契约》，切 stage 必查（见 `contracts-template.md`） |
| 返工 | 范围变更 → 退回受影响的 stage |

## 你只参与两处

1. 开工前与 Spec 把需求聊成规格。
2. 「待你决策」时在 question card 上点一下（决策门槛 / 最终交付；打回 → 回到进行中）。

## 对应到 T3 `dev-factory`

| Multica 状态机 | T3 `dev-factory` |
|---|---|
| `doing` 进行中 | `build-<key>` 写手线程（独立 worktree） |
| `reviewing` 审查中 | `review-<key>-<round>` 审查线程（`code-review` + 五轴 + 清单） |
| Reviewer 通过 → `awaiting_decision` | `accept-<key>-<round>` 验收线程（验收标准 + DoD + 清单），通过才合并 |
| 不通过退回 `doing` | 审查或验收 FAIL → 自动回写手线程返工（共用 `maxRework` 轮） |
| `awaiting_decision` 打回 → `doing` | 部署审批选 `reject`（必写原因）→ 新线程返工 → 审查 → CI → 验收 → 合并 → 再问 |
| `ready_to_merge` 合入 | CI 绿 + 验收 PASS → `pullRequests.act(pr, "merge")` |
| 决策门槛通过 → `done` | 部署审批 `deploy` → 执行 `deployCommand` |
| `blocked` 阻塞 | ticket 标 `blocked`，issue 留评论说明卡在哪一步 |
| Lead 推下一 stage | 依赖分批：有前置关系的 ticket 先跑完再跑下一批（见 `docs/operations.md`） |
