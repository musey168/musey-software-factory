# 工程纪律

这套文档是写手、审查者、验收者的共同底线，来自 Multica 工作区的「工程纪律」文件夹（2026-12-26 同步）。

| 文件 | 是什么 | 谁读 |
|---|---|---|
| `iron-rules.md` | 工程铁律：真实性、文档纪律、结构、性能、交付、拍板、参考项目复用 | 写手、审查者 |
| `definition-of-done.md` | 完成定义（DoD）：每次改动收尾前逐条自查 | 写手、审查者、验收 |
| `review-testing.md` | 测试审查清单：测试是否真的在保护行为 | 审查者 |
| `review-security.md` | 安全审查清单：涉及不可信输入、鉴权、数据处理时 | 审查者 |
| `review-performance.md` | 性能审查清单：Web、接口、查询相关改动 | 审查者 |
| `review-accessibility.md` | 无障碍审查清单：界面改动 | 审查者 |
| `contracts-template.md` | 跨阶段契约模板：多阶段、多 ticket 之间的接口约定 | 规划、Lead |
| `flow-standard.md` | 研发交付·标准版状态机（Multica v2.2）与 T3 `dev-factory` 的对应关系 | 规划、所有角色 |

## 在哪用

- **写手**：`workflows/dev-factory.ts` 的写手说明要求收尾前按 `definition-of-done.md` 自查。
- **审查 / 验收**：`dev-factory` 的 review 步骤逐条对照 issue 的验收标准 + `definition-of-done.md` + 对应清单（测试必查，安全、性能、无障碍按改动面）。没通过自动打回写手重做。
- **部署审批**：`dev-factory` 的部署审批选 `reject` 并写原因，会开新线程从最新主干重做、重审、重合并，再问一次。
- **每个仓库**：`setup-factory-skills` 把本目录复制进目标仓库的 `docs/discipline/`，并在 `AGENTS.md` 的 `## Agent skills` 里登记一行。

## 和 Multica 的关系

- Multica 工作区的《跨阶段契约（CONTRACTS）》是活的、按项目维护的文档（当前 110 KB、114 个版本），留在 Multica 里，不复制进本仓库；这里只放它的模板 `contracts-template.md`。
- 其余 6 篇是固定规则，全文同步到这里。改规则时两边同步：`multica doc update <doc-id>` 改 Multica，再覆盖这里。

## 同步命令

```bash
# 列出工程纪律文件夹里的文档
multica doc list --output json | jq '.docs[] | select(.folder_id=="70512190-44e9-4c11-873a-ca9075645eeb") | {id,title}'

# 取一篇正文
multica doc get <doc-id> --output json | jq -r .content
```
