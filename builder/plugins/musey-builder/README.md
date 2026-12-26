# Musey Builder

Musey 软件工厂的「施工 + 审查」技能包：写手和审查线程的作业规范。

入口是 `musey-builder:builder-mode`，它按任务类型路由到对应技能和 playbook：

- 写手：`builder-mode` → feature / bug-fix / refactoring / investigation playbook → `deslop` → 开 PR
- 审查：`interrogate` / `thermo-nuclear-review` / `thermo-nuclear-code-quality-review`
- 方案：`architect`、`arena`、`swarm`、`figure-it-out`
- 日常：`how`、`why`、`teach`、`recall`、`correct`、`tdd`、`blast-radius`、`fix-ci`、`fix-merge-conflicts` 等

每个技能叫 `musey-builder:<name>`（例如 `musey-builder:builder-mode`）。

## 角色与模型

- 角色默认写在 `models.json`；
- 每台机器的覆盖表在 `~/.config/musey-builder/models.md`，由 `/musey-builder:setup-builder` 生成。

## 目录

| 路径 | 是什么 |
|---|---|
| `skills/` | 69 个技能，每个一个 `SKILL.md` |
| `agents/` | 给 `delegate_task` 用的角色文件（`builder-agent.md` 等） |
| `models.json` | 各角色默认模型档位 |
| `assets/` | 插件图标 |

许可证与第三方声明在仓库根的 `licenses/`。
