# 参与贡献

感谢愿意改进 `dsh-go-bailian-plan`。

仓库：<https://github.com/brickhum0/dsh-go-bailian-plan>。请从 `main` 拉功能分支，提交 issue 或 PR。

## 开发环境

- Node.js >= 20.4（dsh-go 手机端引擎当前使用 Node 24）。
- 无需 npm 依赖；`npm test` 直接运行 Node 脚本。
- 需要 dsh-go 的插件测试宿主才能运行集成段；没有时测试会自动跳过该部分。

## 本地检查

```sh
cd "$DSH_HOME/dsh-go/plugins/dsh-go-bailian-plan"
npm test
node "$DSH_HOME/skills/dsh-go-plugin/kit/bin/check.mjs" . --load --lang zh
```

安装到当前手机引擎：

```sh
dsh plugin --profile web add "$PWD"
```

修改 `lib/` 后需要在 App 的「引擎」页重启引擎；清单和文档改动会热重读。

## 测试要求

- 新功能至少补充正常路径和一种边界/错误路径。
- 测试必须离线、使用 mock fetch，不得使用真实 AccessKey。
- 不要把真实密钥、临时令牌、会话 ID 或诊断原文写进测试/日志。
- 提交前运行 `npm test` 和官方检查器。

## 代码约定

- 现有代码使用 ESM、无分号风格；请保持一致。
- 保留注释里的安全边界和平台限制说明。
- 涉及网络、缓存、并发或刷新顺序的改动，请同时更新 `docs/ARCHITECTURE.md` 和 `CHANGELOG.md`。

## 发布说明

本包的 npm 包名为 `dsh-go-bailian-plan`，`private` 已移除，GitHub 仓库和 `repository` / `homepage` 已设置。发布新版本前：

1. 更新 `CHANGELOG.md` 和版本；
2. 运行测试和官方检查；
3. 按本文件和 `SECURITY.md` 的发布前清单检查真实凭据；
4. 使用 `npm publish --registry=https://registry.npmjs.org` 发布。
