# skills/

| 目录 | 是什么 | 装到哪 |
|---|---|---|
| `planning/` | 29 个规划技能（需求访谈、规格、拆单、审查、调研…）；默认装 16 个主线 | `~/.agents/skills/<名字>/` |
| `t3-workflows/` | T3 工作流语法手册 | `~/.agents/skills/t3-workflows/` |
| `musey-factory/` | 启动/查看/审批这套流水线的 skill | `~/.agents/skills/musey-factory/` |
| `memory/` | 可选：`mem-search` | `~/.agents/skills/mem-search/` |

`musey-builder` 插件（69 个技能）在仓库根 `builder/`，用 `codex plugin add` 装，不复制到这里。

装完用 `bash scripts/doctor.sh` 检查。
