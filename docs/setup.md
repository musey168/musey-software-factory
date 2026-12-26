# 从零装好

前提：macOS 或 Linux；Node 20+（实测 Node 24）；T3 Code 0.1.18+；`git`；`gh` 已 `gh auth login`（账号有 repo、workflow 权限）；`codex` CLI。

## 1. 打开 Workflows

T3 Code → Settings → Labs → 打开 **Workflows**。
（Workflows 是 Labs 功能，只有 T3 服务在线时才会推进。）

## 2. 克隆 + 一键安装

```bash
git clone https://github.com/musey168/musey-software-factory.git
cd musey-software-factory
bash scripts/setup.sh
```

`setup.sh` 做的事（全部来源都是本仓库本地文件，不拉上游仓库）：

1. 把 `skills/t3-workflows`、`skills/musey-factory` 复制到 `~/.agents/skills/`
2. 把 16 个规划技能从 `skills/planning/` 复制到 `~/.agents/skills/`
3. 把 `builder/` 作为本地 marketplace 注册给 Codex，并安装 `musey-builder` 插件
4. 把 `workflows/dev-factory.ts` 复制到 `~/.t3/workflows/`
5. 把 `config/models.template.md` 复制到 `~/.config/musey-builder/models.md`（已有就不覆盖）
6. 合并 T3 设置：打开 Workflows、配好 Context7（Serena 找到就配）、让 Codex provider 加载 `musey-builder`

每个部分可以单独开关：`--skills`、`--planning`、`--planning-all`（27 个全装）、`--builder`、`--workflow`、`--t3`、`--memory`、`--all`（默认那一套，不含 memory）。

## 3. MCP：Context7、Serena

`setup.sh` 默认会合并 Context7 和 Serena 到 `~/.t3/userdata/settings.json`。也可以在 T3 Code → Settings → MCP 手动填 `config/mcp.json`。

```bash
# Context7：不用单独装，配了 npx 会自动拉（版本已固定 4.9.20）
# Serena（可选，大仓库有用）
uv tool install serena-agent
```

`config/mcp.json` 里 Serena 的路径写成绝对路径，按你机器的实际位置改。

## 4. 记忆（可选）

想查跨会话记忆就装 `mem-search`：

```bash
bash scripts/setup.sh --memory
```

它只是查询技能；记忆程序本体要单独装，并按 `config/memory-disable.txt` 关掉没用到的其他技能。

## 5. 准备目标仓库（每个仓库一次）

在要跑流水线的仓库里：

1. 建 GitHub 仓库，`main` 是默认分支。
2. 配 CI：PR 上跑测试。样例见 `config/github-setup.md`。
3. 建标签：`ready-for-agent`、`blocked` 等。
4. 分支保护：把 CI 的 check 设为必需；**不要**设「必须人工 review」（不然自动合并不了）。
5. 注册到 T3：`t3 project add /path/to/repo`。
6. 第一次在该仓库里跑一次 `setup-factory-skills`（见 `docs/usage.md`）。

## 6. 自检

```bash
bash scripts/doctor.sh
```

逐项检查：`t3` 版本、Workflows 开关、`dev-factory.ts` 是否在、skills 是否齐、`musey-builder` 插件是否装了、MCP 是否配、`gh` 登录。

## 7. 第一次真实跑

见 `docs/usage.md` 的「第一次跑通」。
