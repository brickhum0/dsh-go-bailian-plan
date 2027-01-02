# 凭据配置与安全

## 不要提交真实密钥

插件目录、README、测试和 CI 都不包含真实 AccessKey。发布/上传本目录时，以下内容必须排除：

- `$DSH_HOME/.credentials.yaml`（或 `.credentials.yml`）
- `.env` / `.env.*`
- 会话日志、诊断包、聊天导出、含密钥的截图

## 配置方式

### 方式一：在 App 的「百炼 Token Plan」面板里填写

更新到 0.3.7 并重启一次引擎后，打开 dsh-go 的插件详情，或者从会话的「插件」页 / 全部功能进入 **百炼 Token Plan** 面板（三个入口同名；点状态条也打开同一个面板）。面板上半部分显示已用 Credits、总 Credits 和用量百分比，下半部分有 **AccessKey ID**、**AccessKey Secret** 和「保存 AccessKey」，状态区显示「已保存」「只配置了一项」或「未设置」，并列出两项是否已配置。

填写两项并点「保存 AccessKey」后，插件会先用这组新值实际查询一次 Token Plan；只有验证通过才会通过 DSH 凭据服务写入 `ALIBABA_CLOUD_ACCESS_KEY_ID` 和 `ALIBABA_CLOUD_ACCESS_KEY_SECRET`（落在 `$DSH_HOME/.credentials.yaml` 的 `refs` 段），同时清除可能残留的 `ALIBABA_CLOUD_SECURITY_TOKEN`。动作结果只回传空表单和状态，不包含输入值；验证失败时原有凭据不会被覆盖。

输入框不是密码模式，输入时是明文，请注意周围环境；插件不会把输入值写回面板数据或对话。面板里的「清除 AccessKey」会删除本机凭据库里这三个引用，但环境变量仍可能生效。

面板只支持长期 RAM AccessKey，不支持 STS 临时凭据的 Security Token 输入。使用 STS 时请不要用这个面板保存，改为在下面的凭据库里配置三项。

### 方式二：直接写 DSH 凭据库

插件运行时始终从 DSH 凭据库读取引用；面板只是代为写入同一批引用。在 `$DSH_HOME/.credentials.yaml` 的 `refs` 段添加占位符对应的真实值（下面的占位符不是密钥）：

```yaml
refs:
  ALIBABA_CLOUD_ACCESS_KEY_ID: <your-ram-access-key-id>
  ALIBABA_CLOUD_ACCESS_KEY_SECRET: <your-ram-access-key-secret>
  # 仅 STS 临时凭据需要
  # ALIBABA_CLOUD_SECURITY_TOKEN: <your-sts-security-token>
```

也可以使用同名进程环境变量。凭据服务存在时它是权威来源；服务缺席时才回退环境变量。

文件权限保持仅当前用户可读写：

```sh
chmod 600 "$DSH_HOME/.credentials.yaml"
```

这里的 AccessKey 是阿里云 RAM 用户的 AccessKey，不是百炼模型的 `sk-sp-...` API Key。

## RAM 最小权限

建议使用专用 RAM 用户，并参考[百炼 Token Plan 权限与用量文档](https://help.aliyun.com/zh/model-studio/token-plan-permissions-and-usage)授予：

- `AliyunTokenPlanReadOnlyAccess`
- `AliyunBSSReadOnlyAccess`
- 百炼控制台的「订阅套餐」只读权限
- 一条允许 `modelstudio:GenerateCLIAccessToken` 的自定义策略

最后一条很容易漏：插件每次刷新都要用 AK 现场申请短期 CLI 令牌；只授予前面几个系统策略会得到 403 `ImplicitDeny`。最小自定义策略示例：

```json
{
  "Version": "1",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "modelstudio:GenerateCLIAccessToken",
      "Resource": "*"
    }
  ]
}
```

备选是授予 `AliyunBailianFullAccess`，但它包含 `modelstudio:*`，权限范围更大。完整的 RAM 操作步骤、控制台入口和报错排查也收录在 [阿里云 AccessKey 配置指南](reference/阿里云AccessKey配置指南.md) 中（该文原文以 dsh-cost-meter 界面为例，权限部分同样适用于本插件）。

不要使用主账号 AccessKey。若 AccessKey 曾在聊天、截图或日志中出现，请尽快轮换。

## 数据会发到哪里

1. `https://modelstudio.cn-beijing.aliyuncs.com`：只发送 ACS3 签名请求，用于申请短期 CLI 令牌。
2. `https://bailian-cs.console.aliyun.com`：携带短期令牌，查询个人版 usage。

插件不保存额度结果到云端，也不会把密钥写入日志或状态条/面板数据。详见 `SECURITY.md` 和 `docs/ARCHITECTURE.md`。

## 上传前自检

在插件目录运行：

```sh
grep -rnE "LTAI[A-Za-z0-9]{12,}" . --exclude-dir=node_modules
grep -rn "ALIBABA_CLOUD_ACCESS_KEY_SECRET" . --exclude-dir=node_modules
```

正常情况下，`grep` 只应命中文档/变量名，不应命中真实 AccessKey。测试里的 `TEST-AK`、`TEST-SK` 是假数据。

注意：即使插件目录是干净的，**不要把会话日志、诊断包或包含聊天记录的导出文件一起上传**，因为其中可能包含你曾经粘贴过的密钥。
