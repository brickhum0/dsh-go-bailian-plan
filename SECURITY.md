# 安全策略

## 报告漏洞

请不要在公开 issue、聊天记录或截图中粘贴 AccessKey、AccessKey Secret、临时令牌或 `$DSH_HOME/.credentials.yaml` 的内容。

请使用仓库的 [Security → Report a vulnerability](https://github.com/brickhum0/dsh-go-bailian-plan/security/advisories/new) 私有通道；不要公开提交漏洞细节。报告时请描述影响范围、复现步骤和最小必要的脱敏信息。

## 支持版本

只为最新版本提供安全修复。当前版本见 `package.json`。

## 凭据与数据流

- 插件不包含真实 AccessKey。插件在统一的 **百炼 Token Plan** 面板的 AccessKey 区域输入 **AccessKey ID** / **AccessKey Secret**。输入框由 dsh-go 提供，不支持密码掩码，输入时会明文显示；插件只在保存动作中读取它们，先用新值实际查询验证，通过后经 DSH 凭据服务写入 `.credentials.yaml`，不进入 profile 的 `cordis.patch.yml`。
- 保存成功后面板清空输入框；插件只向面板数据/动作结果返回是否已配置和保存位置，不回传 AccessKey；密钥不写入日志、缓存、状态条、弹层或聊天。验证失败时原有凭据不被覆盖。
- 运行时从 DSH 凭据服务读取上述两个引用和可选的 `ALIBABA_CLOUD_SECURITY_TOKEN`，服务缺席时才回退同名环境变量。
- AccessKey 只用于向 `modelstudio.cn-beijing.aliyuncs.com` 的 `GenerateCLIAccessToken` 发起 ACS3-HMAC-SHA256 签名请求。
- 换到的短期 CLI 令牌只发往 `bailian-cs.console.aliyun.com` 的个人版 usage 网关；请求不跟随重定向。
- 密钥、临时令牌和原始响应内容不写入日志、缓存、状态条或弹层数据。
- 没有第三方 npm 运行时依赖；网络、签名和读取逻辑使用 Node.js 内置模块。
- 响应体按字节数限制读取；超时覆盖响应头与响应体。

## 最小权限建议

使用专用的 RAM 用户，并按[百炼 Token Plan 权限文档](https://help.aliyun.com/zh/model-studio/token-plan-permissions-and-usage)授予只读权限；还要允许 `modelstudio:GenerateCLIAccessToken`（插件每次刷新都会用 AK 换取短期 CLI 令牌；只授系统只读策略会在这一步得到 403）。最小策略与排错见 `docs/CREDENTIALS.md` 和 `docs/reference/阿里云AccessKey配置指南.md`。不要使用主账号 AccessKey，也不要把 AccessKey 写进仓库、`.env` 文件或公开 issue。

## 发布前检查

上传或发布前请确认：

```sh
# 仓库/发布包里不应出现真实 AccessKey
grep -rn "LTAI" . --exclude-dir=node_modules
grep -rn "ALIBABA_CLOUD_ACCESS_KEY_SECRET" . --exclude-dir=node_modules
```

重点是不要把 `$DSH_HOME/.credentials.yaml`、`.env`、会话日志、诊断包和聊天导出一起上传。测试与示例只使用 `TEST-AK`、`TEST-SK` 和 `<your-...>` 占位符。
