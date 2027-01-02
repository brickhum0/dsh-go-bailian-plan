# dsh-go-bailian-plan

阿里云百炼个人版 Token Plan 用量状态条，给 **dsh-go 手机 App 原生界面** 使用。

GitHub: <https://github.com/brickhum0/dsh-go-bailian-plan> · 欢迎 fork、拉分支、提 PR（MIT）。

[简体中文](README.md) · [English](README.en.md)

## 显示效果

![百炼 Token Plan 面板：用量百分比与 AccessKey 配置](https://raw.githubusercontent.com/brickhum0/dsh-go-bailian-plan/main/docs/screenshots/usage.jpg)

折叠态是输入框上方的一行胶囊：

```text
百炼 ⠀5.0% ⠀1.00k/20k
```

> `⠀` 是不可见的 U+2800 空位字符。App 会把连续空白压成一个空格，所以这里用「普通空格 + U+2800」表现两个空位。折叠态不显示「已用」和「Credits」；使用分级缩写：已用值固定 2 位小数，总值按 k/M/B 缩写并去掉多余尾零。完整值在弹层。App 的状态条最多 24 个码点，超出时取前 23 个加 `…`。

点击状态条后通过底部 sheet 显示三块大数字：

```text
已用 Credits    1,000.88
总 Credits      20,000
用量百分比      5.0%
```

交互与 App 内置活动条（ActivityStrip → TrajectorySheet）一致：一行胶囊 → 点开底部弹层 → 下拉或点空白收起。

## 功能

- 用阿里云 RAM AccessKey 以 ACS3-HMAC-SHA256 签名申请短期令牌，再查询个人版 Token Plan 用量。
- 折叠态显示 `百炼 百分比 已用值/总值`；展开后上方是已用 Credits、总 Credits 与用量百分比，下方是 AccessKey 配置；插件详情、会话「插件」页和全部功能使用同一个面板。
- 5 分钟共享定时器刷新；`turn.completed` 时立即刷新并使旧缓存失效。
- 统一的「百炼 Token Plan」面板同时显示用量和 AccessKey 配置；插件详情、会话「插件」页、全部功能三个入口同名。
- 同一 epoch 内并发请求合并；弹层可复用状态条 60 秒内的同回合缓存。
- 网络失败、响应体卡住、响应超限、重定向、旧请求迟到都有边界处理。
- 没有第三方 npm 运行时依赖，只用 Node.js 内置模块。

## 安装

从 npm 公开包安装（插件市场使用同一个包名；发布后可用）：

```sh
dsh plugin --profile web add dsh-go-bailian-plan
```

在插件目录执行本地安装（手机本机引擎使用 `web` profile）：

```sh
cd "$DSH_HOME/dsh-go/plugins/dsh-go-bailian-plan"
dsh plugin --profile web add "$PWD"
```

其他用户可以直接从 GitHub 安装：

```sh
dsh plugin --profile web add github:brickhum0/dsh-go-bailian-plan
```

也可以先 `git clone` 仓库，再使用上面的本地路径安装。npm 包名与 GitHub 仓库名统一为 `dsh-go-bailian-plan`。

修改 `lib/` 后需要在 App 的「引擎」页重启引擎；清单和文档改动会自动热重读。卸载：

```sh
dsh plugin --profile web remove dsh-go-bailian-plan
```

## 在 App 里配置 AccessKey

更新到 0.3.7 并重启一次引擎后，插件只提供一个名为 **「百炼 Token Plan」** 的面板。它在以下三个入口都以这个名称出现：

- 插件详情
- 会话里的「插件」页
- 全部功能

点状态条也会打开同一个面板。面板上半部分显示已用 Credits、总 Credits 与用量百分比，下半部分是 AccessKey 配置：**AccessKey ID**、**AccessKey Secret** 和「保存 AccessKey」。

1. 填入阿里云 RAM AccessKey ID 与 Secret（不是百炼模型的 `sk-sp-...` API Key）。
2. 点「保存 AccessKey」。插件会先用新值实际查询一次；验证通过后才写入 DSH 凭据库。动作结果只回传空表单和状态，不把密钥写回面板数据。
3. 状态会显示「已保存」以及两项是否已配置；所有对话共用这组凭据，状态条会立即刷新。

输入框不支持密码模式，输入时明文显示，请注意周围环境；插件不会把输入值写回面板数据或对话。只支持长期 RAM AccessKey；STS 临时凭据没有输入框，请在 `$DSH_HOME/.credentials.yaml` 中配置全部三项。清除按钮会删除本机凭据库里的 ID、Secret 和可选 Security Token，但环境变量仍可能生效。

这个面板不依赖 App 的自动设置页，因此不需要修改 App 文件；更新到 0.3.7 后仍需重启一次引擎加载新插件代码。

## 凭据与权限

**本插件目录、测试和 CI 不包含任何真实 AccessKey。** 运行时从 DSH 凭据库读取以下引用（服务缺席时才回退同名环境变量）；在「百炼 Token Plan」面板的 AccessKey 区域保存时更新的就是前两个引用：

```text
ALIBABA_CLOUD_ACCESS_KEY_ID
ALIBABA_CLOUD_ACCESS_KEY_SECRET
# 仅 STS 临时凭据需要
ALIBABA_CLOUD_SECURITY_TOKEN
```

真实值只保存在本机：`$DSH_HOME/.credentials.yaml` 的 `refs:` 段（面板会代为写入），文件在插件安装目录之外，不会被上传到仓库。测试和示例只用 `TEST-AK`、`TEST-SK`、`<your-...>` 这类占位符。配置格式、RAM 权限和轮换建议见 [docs/CREDENTIALS.md](docs/CREDENTIALS.md)。

建议使用专用 RAM 用户，并按[百炼 Token Plan 权限与用量文档](https://help.aliyun.com/zh/model-studio/token-plan-permissions-and-usage)授予 `AliyunTokenPlanReadOnlyAccess`、`AliyunBSSReadOnlyAccess`、百炼控制台的「订阅套餐」只读权限，以及允许 `modelstudio:GenerateCLIAccessToken` 的自定义策略；缺最后一条会在申请临时令牌时得到 403。最小策略 JSON、控制台步骤和报错排查见 [阿里云 AccessKey 配置指南](docs/reference/阿里云AccessKey配置指南.md)（该文原文以 dsh-cost-meter 界面为例，RAM 权限部分同样适用于本插件）。这里的 AccessKey 是阿里云 RAM AccessKey，不是百炼模型的 `sk-sp-...` API Key。

## 刷新与缓存

- **共享定时器**：所有已订阅的状态条/弹层共用一个 5 分钟定时器。
- **凭据保存**：`credentials/reference-updated` 命中三个相关引用之一时，epoch 递增、清缓存并刷新当前 feed。
- **回合结束**：只处理 `backend=dsh` 的 `turn.completed`；epoch 递增，旧缓存不再作为新鲜值复用，并通知当前会话 feed 刷新。
- **并发**：同一 epoch 的并发读取共享一次 `inflight`；旧 epoch 的结果不会显示。
- **弹层**：`initialForce: false`，可复用同一 epoch 内 60 秒缓存；状态条首帧强制取新值。
- **失败降级**：定时刷新失败且已有旧值时保留旧值并标黄；卸载时中止在途请求、清理定时器。

内部时序、状态字段和错误码见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 目录结构

```text
dsh-go-bailian-plan/
├── .github/workflows/test.yml   # CI：npm test
├── .gitattributes
├── .gitignore
├── CHANGELOG.md
├── CONTRIBUTING.md
├── LICENSE                      # MIT
├── README.md
├── README.en.md
├── SECURITY.md                  # 凭据、漏洞报告、发布前检查
├── THIRD_PARTY_NOTICES.md       # 参考项目归属与 MIT 文本
├── cordis.patch.yml             # dsh plugin 安装补丁
├── package.json
├── lib/
│   ├── bailian.js               # 签名、取数、解析、限时/限长读取
│   ├── index.js                 # 原生插件注册、缓存/定时器/回合/并发控制
│   └── view.js                  # 状态条/弹层文案与显示规则
├── scripts/
│   └── smoke.mjs                # 正常/边界/错误/并发测试
└── docs/
    ├── ARCHITECTURE.md
    ├── CREDENTIALS.md
    ├── TESTING.md
    ├── reference/
    │   └── 阿里云AccessKey配置指南.md
    └── screenshots/
        └── usage.jpg
```

## 开发与测试

```sh
cd "$DSH_HOME/dsh-go/plugins/dsh-go-bailian-plan"
npm test
node "$DSH_HOME/skills/dsh-go-plugin/kit/bin/check.mjs" . --load --lang zh
```

`npm test` 完全离线，使用 mock fetch 覆盖签名请求、统一面板的保存/验证/清除、超时（包括响应体卡住）、重定向、大小限制、5 分钟定时器、并发首帧、缓存、回合结束刷新、错误提示和幂等停止。如果本机有 dsh-go 插件测试宿主，还会运行测试宿主集成段；否则只跑纯离线部分。用例矩阵和风险说明见 [docs/TESTING.md](docs/TESTING.md)。

GitHub Actions 会在 Node 24 下运行 `npm test`。

## 安全

- 只访问两个固定 HTTPS 主机：`modelstudio.cn-beijing.aliyuncs.com` 与 `bailian-cs.console.aliyun.com`。
- 请求不跟随重定向；响应体有字节上限并以流式读取；超时覆盖响应头与响应体。
- 不把 AccessKey、临时令牌、原始上游错误体写入日志、缓存或视图数据。
- 只使用 Node.js 内置模块，没有第三方 npm 运行时依赖。
- 上传/发布前请排除 `$DSH_HOME/.credentials.yaml`、`$DSH_HOME/profiles/*/cordis.patch.yml`、`.env`、会话日志、诊断包和聊天导出；其中任何一个都可能带出曾粘贴过的密钥。

详细安全策略见 [SECURITY.md](SECURITY.md)。

## 已知限制

- 个人版 usage 走百炼控制台的内部网关接口，不是公开稳定 OpenAPI；上游调整后需要更新 `lib/bailian.js` 顶部常量。
- 只支持阿里云中国站个人版（Solo）Token Plan；团队版另有席位接口。
- 额度是账号级总量，包含其它客户端/机器的使用。
- App 的状态条上限是 24 个码点，超出时取前 23 个加 `…`；当前分级缩写（已用 `1.00k`、总值 `20k`）通常能放下，极大数值仍可能被截断，弹层始终完整。
- 回合生成期间 App 会用内置活动条占用输入框上方位置，插件状态条在回合结束后恢复。
- 如果同时启用其它插件的 `composer.strip`，App 会让它们轮流显示；可在对应插件的原生界面开关里关闭其它状态条。
- 旧 App 若没有 `onEvent` 或 `presentation: "sheet"`，会自动降级为无回合监听/推页面板，不会导致整个插件加载失败。

## 许可证与致谢

本项目使用 [MIT License](LICENSE)。

阿里云 AccessKey 申请临时令牌与个人版 usage 流程参考了 [dsh-cost-meter](https://github.com/Han-1413141/dsh-cost-meter)（MIT）；归属和其许可证文本见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。dsh-go 宿主项目见 [ccch1mneyyy/dsh-go](https://github.com/ccch1mneyyy/dsh-go)。

本项目是社区插件，与阿里云/百炼、dsh-go 官方没有隶属或背书关系。

## 参与贡献

GitHub 仓库已公开：<https://github.com/brickhum0/dsh-go-bailian-plan>。欢迎从 `main` 拉分支、提交 issue 和 PR；提交前请看 [CONTRIBUTING.md](CONTRIBUTING.md) 和 [SECURITY.md](SECURITY.md)。

## 发布前检查

当前 npm 包名为 `dsh-go-bailian-plan`（`private` 已移除，`publishConfig.access=public`），GitHub 仓库、`repository` 和 `homepage` 已设置。发布新版本时：

1. 更新 `CHANGELOG.md` 和版本；
2. 运行 `npm test`、官方检查器；
3. 按 [CONTRIBUTING.md](CONTRIBUTING.md) 和 [SECURITY.md](SECURITY.md) 检查是否包含真实凭据或聊天记录；
4. `npm publish --registry=https://registry.npmjs.org`。
