# GitHub 侧的准备（每个仓库一次）

## 1. 标签

`triage` 用 5 个默认标签，流水线用 `ready-for-agent` 当开工信号：

```bash
gh label create ready-for-agent --color 0E8A16 --description "可交给 AI 开工" --force
gh label create needs-triage    --color FBCA04 --description "待分诊" --force
gh label create needs-info      --color FBCA04 --description "缺信息" --force
gh label create ready-for-human --color 1D76DB --description "等人处理" --force
gh label create wontfix         --color FFFFFF --description "不做" --force
gh label create blocked         --color B60205 --description "流水线卡住" --force
```

## 2. CI（PR 上必须跑测试）

`.github/workflows/test.yml` 例子（按项目的测试命令改）：

```yaml
name: test

on:
  pull_request:
  push:
    branches: [main]

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - run: npm ci
      - run: npm test
```

流水线的 `pullRequests.wait` 就是等这里跑出来的 check。check 名字叫 `test`。

## 3. 分支保护：要 CI，不要人工 review

自动合并的前提：**CI 必需 + 不需要人批**。

GitHub 仓库 → Settings → Rules / Branches → 保护 `main`：

- ✅ Require status checks to pass → 选 `test`
- ✅ Require branches to be up to date before merging（可选）
- ❌ Require pull request reviews before merging（**不要开**，开了自动合并会被拒）
- ❌ Require review from Code Owners（**不要开**）

命令行（可选，把 `OWNER/REPO` 和 check 名换掉）：

```bash
gh api --method PUT repos/OWNER/REPO/branches/main/protection \
  -H "Accept: application/vnd.github+json" \
  -f "required_status_checks[strict]=true" \
  -f "required_status_checks[contexts][]=test" \
  -f "enforce_admins=false" \
  -F "required_pull_request_reviews=null" \
  -f "restrictions=null"
```

> 个人账号的**私有**仓库改分支保护可能需要 GitHub Pro；公开仓库免费。不开保护也能跑——workflow 自己会等 CI 绿了才合并。

## 4. 合并方式

workflow 默认 `mergeMethod: "squash"`。仓库 Settings → General → Pull Requests 里允许 Squash merge 即可（默认开）。
