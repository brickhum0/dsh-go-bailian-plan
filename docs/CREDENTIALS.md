# 凭据配置与安全

## 不要提交真实密钥

插件目录、README、测试和 CI 都不包含真实 AccessKey。发布/上传本目录时，以下内容必须排除：

- `$DSH_HOME/.credentials.yaml`（或 `.credentials.yml`）
- `.env` / `.env.*`
- 会话日志、诊断包、聊天导出、含密钥的截图

## 配置方式

推荐使用 DSH 的凭据库。在 `$DSH_HOME/.credentials.yaml` 的 `refs` 段添加占位符对应的真实值（下面的占位符不是密钥）：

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
