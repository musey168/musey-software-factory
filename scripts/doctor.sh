#!/usr/bin/env bash
set -u

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
AGENTS_SKILLS_DIR="${MUSEY_AGENTS_SKILLS_DIR:-$HOME/.agents/skills}"
CODEX_HOME_DIR="${CODEX_HOME:-$HOME/.codex}"
T3_HOME="${T3CODE_HOME:-$HOME/.t3}"
T3_SETTINGS="$T3_HOME/userdata/settings.json"
MODEL_SHEET="${XDG_CONFIG_HOME:-$HOME/.config}/musey-builder/models.md"

OK=0
BAD=0
WARN=0

pass() {
  OK=$((OK + 1))
  printf '[OK]   %s\n' "$1"
}

problem() {
  BAD=$((BAD + 1))
  printf '[!]    %s\n' "$1"
}

warn() {
  WARN=$((WARN + 1))
  printf '[WARN] %s\n' "$1"
}

check_file() {
  if [ -f "$1" ]; then
    pass "$2"
  else
    problem "$3"
  fi
}

say_section() {
  printf '\n%s\n' "$1"
}

say_section "1. 仓库文件"
check_file "$ROOT_DIR/workflows/dev-factory.ts" "workflow 源文件存在" "缺少 workflows/dev-factory.ts"
check_file "$ROOT_DIR/builder/plugins/musey-builder/models.json" "Musey Builder 清单存在" "缺少 musey-builder 插件文件"
check_file "$ROOT_DIR/skills/musey-factory/SKILL.md" "musey-factory skill 存在" "缺少 musey-factory skill"
check_file "$ROOT_DIR/skills/t3-workflows/SKILL.md" "t3-workflows skill 存在" "缺少 t3-workflows skill"
check_file "$ROOT_DIR/docs/discipline/definition-of-done.md" "工程纪律文档存在（docs/discipline）" "缺少 docs/discipline/（工程纪律）"

if command -v node >/dev/null 2>&1; then
  if node --check "$ROOT_DIR/workflows/dev-factory.ts" >/dev/null 2>&1 \
    || node --experimental-strip-types --check "$ROOT_DIR/workflows/dev-factory.ts" >/dev/null 2>&1; then
    pass "workflow 语法检查通过"
  else
    problem "workflow 语法检查失败（node --check workflows/dev-factory.ts）"
  fi
else
  problem "找不到 node"
fi

say_section "2. T3 Code"
if command -v t3 >/dev/null 2>&1; then
  pass "t3 已安装：$(t3 --version 2>/dev/null | head -n 1)"
else
  problem "找不到 t3 命令"
fi

if [ -f "$T3_SETTINGS" ]; then
  if T3_SETTINGS="$T3_SETTINGS" node -e '
    const s = JSON.parse(require("node:fs").readFileSync(process.env.T3_SETTINGS, "utf8"));
    process.exit(s.workflowsEnabled === true ? 0 : 1);
  '; then
    pass "T3 Workflows 已打开"
  else
    problem "T3 Workflows 没打开（Settings → Labs → Workflows）"
  fi
else
  problem "找不到 T3 设置：$T3_SETTINGS"
fi

check_file "$T3_HOME/workflows/dev-factory.ts" "dev-factory 已复制到 T3 workflows 目录" "dev-factory 还没复制到 $T3_HOME/workflows/"

say_section "3. 技能"
MISSING_SKILLS=""
for name in t3-workflows musey-factory setup-factory-skills grill-me grill-with-docs grilling to-spec to-tickets code-review triage wayfinder prototype research domain-modeling implement implement-spec ask-factory handoff; do
  if [ ! -f "$AGENTS_SKILLS_DIR/$name/SKILL.md" ]; then
    MISSING_SKILLS="$MISSING_SKILLS $name"
  fi
done

if [ -z "$MISSING_SKILLS" ]; then
  pass "核心技能和 16 个规划技能都在 $AGENTS_SKILLS_DIR"
else
  problem "缺少技能：$MISSING_SKILLS"
fi

if [ -f "$AGENTS_SKILLS_DIR/mem-search/SKILL.md" ]; then
  pass "mem-search 已安装"
else
  warn "mem-search 没装（可选）"
fi

say_section "4. Musey Builder"
if command -v codex >/dev/null 2>&1; then
  PLUGIN_LIST="$(codex plugin list 2>/dev/null || true)"
  if printf '%s\n' "$PLUGIN_LIST" | grep -Eq 'musey-builder@musey-builder[[:space:]]+installed, enabled'; then
    pass "Codex 插件 musey-builder 已安装并启用"
  else
    problem "Codex 插件 musey-builder 没装或没启用"
  fi
else
  problem "找不到 codex 命令"
fi

if find "$CODEX_HOME_DIR/plugins" -path '*musey-builder*builder-mode/SKILL.md' -print -quit 2>/dev/null | grep -q .; then
  pass "builder-mode 技能文件在 Codex 插件目录里"
else
  problem "Codex 插件目录里找不到 builder-mode"
fi

check_file "$MODEL_SHEET" "模型表已生成：$MODEL_SHEET" "模型表不存在：$MODEL_SHEET"

say_section "5. MCP 与 GitHub"
if [ -f "$T3_SETTINGS" ]; then
  if T3_SETTINGS="$T3_SETTINGS" node -e '
    const s = JSON.parse(require("node:fs").readFileSync(process.env.T3_SETTINGS, "utf8"));
    process.exit(s.mcpServers && s.mcpServers.context7 ? 0 : 1);
  '; then
    pass "Context7 MCP 已配置"
  else
    problem "Context7 MCP 没配置"
  fi

  if T3_SETTINGS="$T3_SETTINGS" node -e '
    const s = JSON.parse(require("node:fs").readFileSync(process.env.T3_SETTINGS, "utf8"));
    process.exit(s.mcpServers && s.mcpServers.serena ? 0 : 1);
  '; then
    pass "Serena MCP 已配置"
  else
    warn "Serena MCP 没配置（可选）"
  fi
fi

if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
  pass "GitHub CLI 已登录"
else
  problem "GitHub CLI 没登录（gh auth login）"
fi

printf '\n汇总：%d 项通过，%d 项警告，%d 项需要修\n' "$OK" "$WARN" "$BAD"
if [ "$BAD" -gt 0 ]; then
  exit 1
fi
