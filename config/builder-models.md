# Musey Builder 模型表（`~/.config/musey-builder/models.md`）

这是 `musey-builder` 自己派的子代理（`delegate_task` / arena / swarm / interrogate）用哪个模型的设置，不影响 T3 Workflow 里的写手、审查线程（它们用项目默认模型）。

由 `/musey-builder:setup-builder` 生成，也可以直接改这个文件。写法：`<provider>/<model> <option>=<value>`，一行一个角色。

```md
# musey-builder model configuration (T3). One line per role. Delete a line to fall back to the skill default.
# defaults: 3
# budget: large
feature, refactoring: codex/deepseek-v4.1-flash-1214 reasoningEffort=high
bug-fix: codex/deepseek-v4.1-flash-1214 reasoningEffort=high
perf-issue: codex/deepseek-v4.1-flash-1214 reasoningEffort=high
hillclimb: codex/deepseek-v4.1-flash-1214 reasoningEffort=high
judgment and prose: codex/deepseek-v4.1-flash-1214 reasoningEffort=high
arena runners: codex/deepseek-v4.1-flash-1214 reasoningEffort=high, codex/qwen4-max reasoningEffort=high
arena cross-judge pool: codex/qwen4-max reasoningEffort=high, codex/deepseek-v4.1-flash-1214 reasoningEffort=high
swarm workers: codex/deepseek-v4.1-flash-1214 reasoningEffort=high
interrogate reviewers: codex/deepseek-v4.1-flash-1214 reasoningEffort=high, codex/qwen4-max reasoningEffort=high
```

注意：

- 模型名要写 T3 里**真实存在**的 `provider/model`；换电脑或换模型后先看 T3 的模型列表再填。
- Codex provider 的 `reasoningEffort` 最高是 `high`。
