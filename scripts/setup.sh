#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
AGENTS_SKILLS_DIR="${MUSEY_AGENTS_SKILLS_DIR:-$HOME/.agents/skills}"
T3_HOME="${T3CODE_HOME:-$HOME/.t3}"
T3_SETTINGS="$T3_HOME/userdata/settings.json"
CODEX_BIN="${CODEX_BIN:-codex}"
MUSEY_CONFIG_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/musey-builder"
MODEL_SHEET="$MUSEY_CONFIG_DIR/models.md"

PLANNING_DEFAULT=(
  setup-factory-skills
  grill-me
  grill-with-docs
  grilling
  to-spec
  to-tickets
  code-review
  triage
  wayfinder
  prototype
  research
  domain-modeling
  implement
  implement-spec
  ask-factory
  handoff
)

DO_CORE=0
DO_PLANNING=0
DO_PLANNING_ALL=0
DO_BUILDER=0
DO_WORKFLOW=0
DO_T3=0
DO_MEMORY=0
ANY=0

usage() {
  cat <<'EOF'
用法：bash scripts/setup.sh [选项]

不传选项时默认安装：核心技能、16 个规划技能、Musey Builder 插件、workflow、T3 设置。

  --all           默认那一套（不含记忆）
  --skills        安装 t3-workflows、musey-factory
  --planning      安装 16 个规划技能
  --planning-all  安装 skills/planning 下的全部 27 个技能
  --builder       注册本地 marketplace，安装 musey-builder 插件，生成模型表
  --workflow      复制 dev-factory.ts 到 T3 workflow 目录
  --t3            合并 T3 设置：打开 Workflows、配置 Context7/Serena、让 Codex 线程加载插件
  --memory        安装 mem-search 查询技能（记忆程序本体要另外安装）
  -h, --help      显示本说明
EOF
}

fail() {
  printf '错误：%s\n' "$*" >&2
  exit 1
}

say() {
  printf '%s\n' "$*"
}

if [ "$#" -eq 0 ]; then
  set -- --all
fi

while [ "$#" -gt 0 ]; do
  case "$1" in
    --all)
      DO_CORE=1
      DO_PLANNING=1
      DO_BUILDER=1
      DO_WORKFLOW=1
      DO_T3=1
      ANY=1
      ;;
    --skills)
      DO_CORE=1
      ANY=1
      ;;
    --planning)
      DO_PLANNING=1
      ANY=1
      ;;
    --planning-all)
      DO_PLANNING=1
      DO_PLANNING_ALL=1
      ANY=1
      ;;
    --builder)
      DO_BUILDER=1
      ANY=1
      ;;
    --workflow)
      DO_WORKFLOW=1
      ANY=1
      ;;
    --t3)
      DO_T3=1
      ANY=1
      ;;
    --memory)
      DO_MEMORY=1
      ANY=1
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      fail "不认识的选项：$1（用 --help 看用法）"
      ;;
  esac
  shift
done

[ "$ANY" -eq 1 ] || fail "没有选择任何安装项"

copy_skill_dir() {
  local src="$1"
  local name="$2"
  local dest="$AGENTS_SKILLS_DIR/$name"
  [ -f "$src/SKILL.md" ] || fail "技能缺少 SKILL.md：$src"
  mkdir -p "$dest"
  find "$dest" -mindepth 1 -delete
  cp -R "$src/." "$dest/"
  say "  skill  $name -> $dest"
}

install_core_skills() {
  say "安装核心技能"
  copy_skill_dir "$ROOT_DIR/skills/t3-workflows" "t3-workflows"
  copy_skill_dir "$ROOT_DIR/skills/musey-factory" "musey-factory"
}

install_planning_skill() {
  copy_skill_dir "$ROOT_DIR/skills/planning/$1" "$1"
}

install_planning() {
  say "安装规划技能"
  if [ "$DO_PLANNING_ALL" -eq 1 ]; then
    for dir in "$ROOT_DIR"/skills/planning/*/; do
      [ -d "$dir" ] || continue
      install_planning_skill "$(basename "$dir")"
    done
  else
    for name in "${PLANNING_DEFAULT[@]}"; do
      install_planning_skill "$name"
    done
  fi
}

install_builder() {
  say "安装 Musey Builder 插件"
  command -v "$CODEX_BIN" >/dev/null 2>&1 || fail "找不到 codex 命令行，先安装 Codex CLI"
  [ -f "$ROOT_DIR/builder/.agents/plugins/marketplace.json" ] || fail "builder 本地 marketplace 不完整"

  "$CODEX_BIN" plugin marketplace add "$ROOT_DIR/builder" --json >/dev/null
  "$CODEX_BIN" plugin add musey-builder@musey-builder --json >/dev/null
  say "  plugin  musey-builder@musey-builder（本地源：$ROOT_DIR/builder）"

  mkdir -p "$MUSEY_CONFIG_DIR"
  if [ -f "$MODEL_SHEET" ]; then
    say "  model   $MODEL_SHEET 已存在，保留原文件"
  else
    cp "$ROOT_DIR/config/models.template.md" "$MODEL_SHEET"
    say "  model   $MODEL_SHEET"
  fi
}

install_workflow() {
  say "安装 dev-factory workflow"
  mkdir -p "$T3_HOME/workflows"
  cp "$ROOT_DIR/workflows/dev-factory.ts" "$T3_HOME/workflows/dev-factory.ts"
  say "  workflow -> $T3_HOME/workflows/dev-factory.ts"
}

merge_t3_settings() {
  say "合并 T3 设置"
  mkdir -p "$(dirname "$T3_SETTINGS")"
  T3_SETTINGS="$T3_SETTINGS" SERENA_BIN="${SERENA_BIN:-$(command -v serena || true)}" node <<'NODE'
const fs = require("node:fs");
const path = require("node:path");

const file = process.env.T3_SETTINGS;
const serena = process.env.SERENA_BIN || "";
let data = {};

if (fs.existsSync(file)) {
  const raw = fs.readFileSync(file, "utf8").trim();
  if (raw) data = JSON.parse(raw);
  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, "");
  fs.copyFileSync(file, `${file}.bak.${stamp}`);
}

data.workflowsEnabled = true;
data.mcpServers = data.mcpServers || {};
data.mcpServers.context7 = {
  command: "npx",
  args: ["-y", "@upstash/context7-mcp@4.9.20"],
};

if (!data.mcpServers.serena && serena) {
  data.mcpServers.serena = {
    command: serena,
    args: ["start-mcp-server", "--project-from-cwd", "--context=codex"],
  };
}

data.providerInstances = data.providerInstances || {};
const codex = data.providerInstances.codex = data.providerInstances.codex || {};
codex.driver = codex.driver || "codex";
codex.config = codex.config || {};
const flag = "-c plugins.musey-builder@musey-builder.enabled=true";
const oldArgs = String(codex.config.launchArgs || "").trim();
if (!oldArgs.includes(flag)) {
  codex.config.launchArgs = oldArgs ? `${oldArgs} ${flag}` : flag;
}

const tmp = path.join(path.dirname(file), `.settings.${process.pid}.tmp`);
fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`);
fs.renameSync(tmp, file);
NODE
  say "  settings -> $T3_SETTINGS"
  say "  T3 正在运行的话，重启 T3 或刷新 MCP 后生效"
}

install_memory_skill() {
  say "安装记忆查询技能"
  copy_skill_dir "$ROOT_DIR/skills/memory/mem-search" "mem-search"
  say "  记忆程序本体需要单独安装；只用查询技能不够"
}

[ "$DO_CORE" -eq 1 ] && install_core_skills
[ "$DO_PLANNING" -eq 1 ] && install_planning
[ "$DO_BUILDER" -eq 1 ] && install_builder
[ "$DO_WORKFLOW" -eq 1 ] && install_workflow
[ "$DO_T3" -eq 1 ] && merge_t3_settings
[ "$DO_MEMORY" -eq 1 ] && install_memory_skill

say ""
say "完成。运行 bash scripts/doctor.sh 做自检。"
