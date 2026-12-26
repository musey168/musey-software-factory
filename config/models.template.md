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
