# 阿里云 AccessKey（AK/SK）配置指南

> **收录说明**：本文原文以 dsh-cost-meter 的「设置 → 费用 → 额度 → 千问 Qwen Token Plan」界面为例编写，随 `dsh-go-bailian-plan` 作为 RAM 权限与排错参考资料收录。\
> 从 0.3.6 起，本插件在 dsh-go 的插件详情 / 会话「插件」页 / 全部功能中提供统一的 **百炼 Token Plan** 面板；面板下方是 AccessKey 配置，可输入 **AccessKey ID** / **AccessKey Secret**，验证通过后值写入 DSH 凭据库的 `ALIBABA_CLOUD_ACCESS_KEY_ID` / `ALIBABA_CLOUD_ACCESS_KEY_SECRET` 引用。插件运行时从凭据库读取（服务缺席时回退同名环境变量），状态条会自动查询。\
> 下文的 RAM 权限配置（尤其是 `modelstudio:GenerateCLIAccessToken` 自定义策略）和排错表同样适用于本插件；涉及 dsh-cost-meter 界面操作的部分请以本插件 README 和 `docs/CREDENTIALS.md` 为准。


> **适用场景**：在 **dsh-cost-meter** 插件中用「阿里云 AccessKey」来源查询 **千问（Qwen）Token Plan** 套餐的已用/剩余额度；同一组 RAM 密钥也供插件的「千问 / 阿里云余额」查询使用。
> **验证环境**：Windows · DSH Desktop · dsh-cost-meter 1.9.130 · 阿里云中国站（华北 2·北京）
> **整理日期**：2026-12-27

本文所有密钥、账号信息均为占位符，形如 `<YOUR_ACCESS_KEY_ID>`。请勿把真实的 AccessKey ID / Secret / Security Token 写进文档、截图或聊天记录。

---

## 0. 一页结论

1. 用**主账号**在 RAM 控制台创建一个 **RAM 子账号**，并生成**永久 AccessKey**（得到 AccessKey ID 和 AccessKey Secret；没有 Security Token）。
2. 给这个子账号授予：
   - `AliyunTokenPlanReadOnlyAccess`（Token Plan 只读）
   - `AliyunBSSReadOnlyAccess`（费用中心只读）
   - 一条包含 `modelstudio:GenerateCLIAccessToken` 的自定义策略（或授予 `AliyunBailianFullAccess`，权限更大）
3. 主账号在**百炼控制台 → 账号管理**中，给该子账号分配「订阅套餐」（官方文档写作「管理员或订阅套餐」）权限。
4. 打开 DSH：`设置 → 费用 → 额度 → 千问 Qwen Token Plan`，把「额度来源」下拉框选为「阿里云 AccessKey」，填 AccessKey ID 和 AccessKey Secret，**Security Token 留空**，点「刷新」。
5. 卡片上出现「本月已用比例 + 重置时间」即配置成功。

> **最容易踩的坑**：只授了 `AliyunTokenPlanReadOnlyAccess` 仍然会失败。插件每次刷新都要用 AK 现场调用 `modelstudio:GenerateCLIAccessToken` 去换临时令牌，缺这条权限会返回 **403 `ImplicitDeny`**，面板上显示的是「获取百炼临时令牌失败，请检查 RAM 密钥、STS 有效期和系统时间。」

---

## 1. 前置条件

| # | 条件 | 说明 / 在哪里确认 |
|---|------|-------------------|
| 1 | 阿里云账号已完成实名认证 | 主账号登录阿里云控制台 → 右上角头像 → 账号与实名认证 |
| 2 | 已订阅千问 Token Plan（中国站个人版） | 百炼控制台 →「我的订阅」查看套餐状态。插件文档注明「阿里云 AccessKey」来源适用于中国站个人版 |
| 3 | 有主账号，或具备 RAM 管理权限的管理员账号 | 后续创建用户、授权需要主账号，或被授予 `AliyunRAMFullAccess` 的 RAM 用户 |
| 4 | 已安装 dsh-cost-meter（≥ 1.9.108） | DSH → 设置 → 费用 → 额度 → 千问 Qwen Token Plan，能看到「额度来源」下拉框 |
| 5（可选） | Node.js ≥ 20 + `bailian-cli` | 仅第 6.2 节用 CLI 复核时需要；只用插件不需要安装 |
| 6 | 系统时间准确 | Windows：设置 → 时间和语言 → 日期和时间 → 打开「自动设置时间」；签名请求对时间偏差敏感 |

> 不要用 Token Plan 的模型调用密钥（`sk-sp-` 开头）来填这里——它不能查询额度。这里要的是**阿里云 RAM 的 AccessKey**。

---

## 2. 控制台入口速查

| 要做什么 | 入口路径 | 直达链接 |
|----------|----------|----------|
| 创建 RAM 用户 / 查看 AccessKey | RAM 控制台 → 人员管理 → 用户 | https://ram.console.aliyun.com/users |
| 给 RAM 用户授权 | RAM 控制台 → 人员管理 → 用户 → 目标用户 → 权限管理 → 新增授权 | https://ram.console.aliyun.com/users |
| 创建自定义权限策略 | RAM 控制台 → 权限管理 → 权限策略 → 创建权限策略 | https://ram.console.aliyun.com/policies |
| 百炼控制台：分配订阅套餐权限 | 百炼控制台 → 右上角设置图标 → 左侧「账号管理」→ 目标 RAM 用户 → 权限管理 | https://bailian.console.aliyun.com/ |
| 查看余额 / 账单 | 费用与成本控制台 → 账户总览 | https://usercenter2.aliyun.com/ |
| 插件设置 | DSH → 设置 → 费用 → 额度 → 千问 Qwen Token Plan | — |

> 菜单位置可能随阿里云控制台改版略有调整，以控制台实际显示为准；上表路径与 2026-12-27 的官方文档一致。

---

## 3. 步骤一：创建 RAM 子账号并获取 AccessKey

> 以下用**主账号**操作。不要为阿里云主账号创建 AccessKey。

1. 打开 RAM 控制台 → 左侧 **人员管理 → 用户** → 点击 **创建用户**。
2. **登录名**：填 `<YOUR_RAM_USER_NAME>`（例如 `dsh-quota-reader`）；**显示名称**：填 `<YOUR_RAM_DISPLAY_NAME>`。
3. **访问方式**：勾选 **OpenAPI 调用访问**。是否同时勾选「控制台访问」不影响插件查询（若想让该子账号登录百炼控制台看「我的订阅」，可一并勾选并设置密码）。
4. 完成安全验证 → 点击 **确定**。
5. 页面会**一次性**展示生成的 AccessKey，请立即复制保存到密码管理器。本文中记为：
   - AccessKey ID：`<YOUR_ACCESS_KEY_ID>`
   - AccessKey Secret：`<YOUR_ACCESS_KEY_SECRET>`

   > 页面**不会**出现 Security Token —— 说明这是长期凭证，插件里的 Security Token 保持留空即可。AccessKey Secret 只显示一次，关闭页面后无法再次查看；丢失只能删除旧 Key 重新创建。
6. 如果 RAM 用户已经存在：RAM 控制台 → 人员管理 → 用户 → 目标用户 → **认证管理 → AccessKey → 创建 AccessKey**。

---

## 4. 步骤二：给 RAM 子账号授权（共三处，缺一不可）

### 4.1 RAM 系统策略（官方要求）

| 策略名称 | 作用 | 必要性 |
|----------|------|--------|
| `AliyunTokenPlanReadOnlyAccess` | Token Plan 订阅、用量只读 | 必需 |
| `AliyunBSSReadOnlyAccess` | 费用中心只读（「我的订阅」页面、账单、余额） | 必需（查额度至少需要只读） |

> 需要**管理**订阅时才用 `AliyunTokenPlanFullAccess` / `AliyunBSSFullAccess`；只查剩余额度，只读策略足够。

**操作步骤（主账号）：**

1. RAM 控制台 → **人员管理 → 用户** → 点击目标子账号用户名。
2. 进入 **权限管理** 页签（或在用户列表该用户行的「操作 → 添加权限」）→ 点击 **新增授权**。
3. 权限范围选择 **整个云账号**（或按需指定资源范围）。
4. 在权限策略列表里搜索并勾选：
   - `AliyunTokenPlanReadOnlyAccess`
   - `AliyunBSSReadOnlyAccess`
5. 点击 **确定**，完成授权。

### 4.2 自定义策略：允许换取百炼临时令牌（实测必需）

**为什么需要**：插件会先用 AK 签名调用百炼 ModelStudio OpenAPI 的 `GenerateCLIAccessToken`（权限动作 `modelstudio:GenerateCLIAccessToken`）换取临时令牌。我们实测只授予了官方 Token Plan 文档列出的策略时，这一步会返回：

```
HTTP 403
{"code":"NoPermission","message":"You are not authorized to perform this action.",
 "AccessDeniedDetail":{"AuthAction":"modelstudio:GenerateCLIAccessToken",
 "AuthPrincipalType":"SubUser","NoPermissionType":"ImplicitDeny"}}
```

**最小化的自定义策略（推荐）：**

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

**操作步骤（主账号或被授予 `AliyunRAMFullAccess` 的 RAM 用户）：**

1. RAM 控制台 → 左侧 **权限管理 → 权限策略** → 点击 **创建权限策略**。
2. 切换到 **脚本编辑**，粘贴上面的 JSON。
3. 点击 **确定** → 填写策略名称（占位符 `<YOUR_CUSTOM_POLICY_NAME>`，例如 `DshCostMeterQwenTokenPlanRead`）与备注 → 再次 **确定**。
4. 回到 **人员管理 → 用户 → 目标子账号 → 权限管理 → 新增授权**，搜索并勾选刚创建的自定义策略 → **确定**。

> 备选：授予系统策略 `AliyunBailianFullAccess` 也能通过（它包含 `modelstudio:*`），但权限范围大得多，仅在你不愿使用自定义策略时考虑。

### 4.3 百炼控制台：分配「订阅套餐」权限（官方第 3 步）

1. 用**主账号**（超级管理员）登录百炼控制台：https://bailian.console.aliyun.com/
2. 右上角 **设置图标** → 左侧导航选择 **账号管理**。
3. 找到目标 RAM 子账号 → 点击 **权限管理**（编辑权限）。
4. 在弹窗中切换到 **其他** 页签（或页面权限列表），勾选 **订阅套餐**（官方文档表述为「管理员或订阅套餐」；勾选「管理员」也可）。
5. 点击 **确定**。

> 完成 4.1–4.3 后，RAM 变更通常需要数十秒到几分钟生效。可以等 1–2 分钟后再点插件卡片上的「刷新」；不需要重新填写 AK/SK。

---

## 5. 步骤三：在 dsh-cost-meter 中填写凭据

> **本插件读者请跳过本节界面操作**：`dsh-go-bailian-plan` 没有 dsh-cost-meter 的「设置 → 费用 → 额度」页面。请在 dsh-go 的 **百炼 Token Plan** 面板下方的 AccessKey 区域填写 **AccessKey ID** / **AccessKey Secret**，它们会在验证后写入 DSH 凭据库；也可以直接在 `$DSH_HOME/.credentials.yaml` 的 `refs:` 段配置 `ALIBABA_CLOUD_ACCESS_KEY_ID` / `ALIBABA_CLOUD_ACCESS_KEY_SECRET`（或使用同名环境变量）。STS 临时凭据只放在凭据库或环境变量中。详见本插件 `docs/CREDENTIALS.md`。本节保留原文是为了说明凭据的保存位置和 Security Token 规则。


1. 打开 DSH Desktop → **设置 → 费用 → 额度** → 展开 **千问 Qwen Token Plan** 卡片，打开启用开关。
2. **额度来源** 下拉框选择 **阿里云 AccessKey**。
3. **AccessKey ID** 一行点击 **编辑凭据** → 粘贴 `<YOUR_ACCESS_KEY_ID>` → 保存。保存后输入框不显示明文、状态变为「已配置（来源：文件）」属于正常现象。
4. **AccessKey Secret** 一行点击 **编辑凭据** → 粘贴 `<YOUR_ACCESS_KEY_SECRET>` → 保存。
5. **Security Token** 保持 **「未配置」**。
   - 长期 RAM AccessKey 没有 Security Token，填了反而会出错。
   - 只有使用 STS 临时凭证（AccessKeyId + AccessKeySecret + SecurityToken 三项配套）时才填 `<YOUR_STS_SECURITY_TOKEN>`。
6. 点击卡片上的 **刷新**。

**补充说明：**

- 这两项凭据与插件的「千问 / 阿里云余额」共用同一组 RAM 密钥，修改或清除其中一处会同时影响两处。
- 也可以用 **DSH 主机环境变量** 提供，效果相同：`ALIBABA_CLOUD_ACCESS_KEY_ID`、`ALIBABA_CLOUD_ACCESS_KEY_SECRET`（STS 再加 `ALIBABA_CLOUD_SECURITY_TOKEN`）。
- 凭据保存在 DSH 凭据库中（本机为 `%USERPROFILE%\.dsh\.credentials.yaml`）；插件不会把密钥和临时令牌写入账本或回传给浏览器。

---

## 6. 步骤四：验证

> **本插件读者请改看状态条**：`dsh-go-bailian-plan` 会在聊天输入框上方显示 `百炼 百分比 已用值/总值`；点击可打开底部弹层。本节的面板截图说明属于 dsh-cost-meter，仅用于展示同一条查询链路的预期结果。


### 6.1 插件面板验证（主验证方式）

点击「刷新」后等待几秒，卡片会显示接口返回的数据：

- **本月已用比例**（百分比）和 **重置时间**（北京时间，通常为下月对应日的 00:00）；
- 当接口同时返回月已用 Credits 与月总 Credits 时，还会显示两者数值；
- 示例（数值为示意）：`本月已用 1.23%`，`重置时间 2027-02-01 00:00`。

出现百分比且没有错误提示，就说明三步链路全部通过：

```
AK/SK 签名成功 → GenerateCLIAccessToken 换取临时令牌成功 → 查到 Token Plan 用量
```

> 账号用量涵盖其他客户端的调用，所以显示的是**账号级**用量，不参与插件的本地账单/每 1% 额度估算。

### 6.2 用百炼 CLI 复核同一把 AK（可选，进阶）

适合想看到原始错误码、确认权限是否生效的情况。需要 Node.js ≥ 20。在 **PowerShell** 中执行：

```powershell
npm install -g bailian-cli@latest
bl --version
bl auth login --open-api --access-key-id <YOUR_ACCESS_KEY_ID> --access-key-secret <YOUR_ACCESS_KEY_SECRET>
bl auth status --output json --quiet
bl usage token-plan --output json --quiet
```

**预期结果：**

- `bl auth status` 的 JSON 中 `authenticated` 为 `true`，且 `openapi` 一节有 `access_key_id`（只显示前后几位掩码）。
- `bl usage token-plan` 退出码为 0，并输出 JSON，例如（示意值）：

```json
{"per1MonthPercentage":0.0123,"per1MonthResetTime":1800000000000,"hasQuotaData":true}
```

  - `per1MonthPercentage` 是 0–1 的小数比例（`0.0123` = 1.23%），不是 0–100 的百分数；
  - `per1MonthResetTime` 是 Unix 毫秒时间戳；
  - `hasQuotaData: true` 表示拿到了额度数据。
- 输出里可能出现 `AUTH_CREDENTIAL_EXCHANGED`（警告）：这是 CLI 自动更换 Console Token 并保存的提示，属正常现象。
- `bl usage coding-plan --output json --quiet` 返回 `{}` 只表示没有 Coding Plan 订阅，与本问题无关。

> 这只用于复核同一条权限链路；插件本身使用 AK 直连查询，**不依赖** `bl`。
> 想读退出码可执行：`bl usage token-plan --output json --quiet; "exit=$LASTEXITCODE"`。
> 注意：`bl auth login --open-api ...` 会把真实的 AccessKey Secret 带进命令行，可能被 PowerShell 历史记录保存；介意的话可以跳过本节、只用插件界面验证，或在验证后检查并清理当前会话历史与 PowerShell 历史文件里含该密钥的那一条记录（不要直接删除整个历史文件）。

---

## 7. 常见报错排查

> **提示文案差异**：下表中的「面板」提示原文来自 dsh-cost-meter；`dsh-go-bailian-plan` 会把底层错误映射为 `missing/auth/permission/network/redirect/invalid/aborted` 并显示在状态条上，详见本插件 `docs/ARCHITECTURE.md`。原因和处理方式相同。


> 改完权限后直接点卡片「刷新」重试即可，不需要重填 AK/SK。若刚刚授权，先等 1–2 分钟。

| 报错 / 现象（原文或关键特征） | 原因 | 处理 |
|-------------------------------|------|------|
| 面板：**「获取百炼临时令牌失败，请检查 RAM 密钥、STS 有效期和系统时间。」** | 插件「用 AK 换临时 Console Token」这一步失败；该步骤的任何 401/403/网络异常都会显示为这句笼统提示 | 先按下一行 403 缺 `modelstudio:GenerateCLIAccessToken` 处理（最常见）；核对 AK/SK；STS 用户检查是否过期、是否填 Security Token；校准系统时间后重试 |
| `BailianGateway.Team.NotAuthorised (HTTP 200; code=BailianGateway.Team.NotAuthorised)` | RAM 子账号没有 Token Plan / 百炼账号管理授权（注意 HTTP 状态是 200，但 body 是错误） | 补齐 4.1 的两个系统策略和 4.3 的百炼「订阅套餐/管理员」权限；等 1–2 分钟再刷新 |
| 403 `NoPermission`，且 `AccessDeniedDetail.AuthAction = modelstudio:GenerateCLIAccessToken`、`NoPermissionType = ImplicitDeny`、`AuthPrincipalType = SubUser` | RAM 子账号缺少换取临时令牌的动作权限 | 按 4.2 添加自定义策略（或授 `AliyunBailianFullAccess`）；授权生效后直接点刷新 |
| `SignatureDoesNotMatch`（HTTP 400） | AK ID 与 Secret 不配对；复制 Secret 时带了空格/换行/引号；两行填的不是同一对 | 从 RAM 控制台重新完整复制；或在该用户「认证管理 → AccessKey」新建一对，先停用旧的后重填 |
| `InvalidAccessKeyId.NotFound` / `InvalidAccessKeyId` | AccessKey ID 写错，或该 Key 已被禁用/删除 | RAM 控制台 → 用户 → 认证管理 → AccessKey，核对状态；新建后重填 |
| 换取令牌成功，但查询用量时报无权限（403） | 缺 Token Plan 读权限或百炼控制台权限 | 补 4.1 的 `AliyunTokenPlanReadOnlyAccess` 与 4.3 权限 |
| 百炼控制台「我的订阅」页面为空 / 看不到套餐 | 子账号缺费用中心权限（官方 FAQ 指出的常见原因） | 授予 `AliyunBSSReadOnlyAccess`（管理用 `AliyunBSSFullAccess`） |
| `ExpiredToken` / `SecurityTokenExpired` / `InvalidSecurityToken` | 使用 STS 临时凭证且已过期，或填了 AK/SK 却没填对应的 Security Token | 长期方案：换回 RAM 长期 AK 并**清空** Security Token；STS 方案：重新申领并三项一起更新 |
| 面板显示「已配置（来源：文件）」但仍报同样错误 | 「已配置」只说明凭据已写入，不代表密钥正确或有权限；也可能是 RAM 策略尚未生效 | 按上面的 403 / 签名错误排查；等 1–2 分钟再刷新；确认改的是该 AccessKey 所属的 RAM 子账号 |
| 把 Token Plan 的 `sk-sp-` 密钥填进 AK 栏 | 密钥类型不对（模型调用密钥 ≠ RAM AccessKey） | 改用 RAM 子账号的 AccessKey ID / AccessKey Secret |
| 团队版 / 国际站看不到该来源或查不到额度 | 插件文档注明此来源适用于中国站个人版 | 在卡片把「额度来源」切换为「官方 CLI」或「百炼 CLI」，按插件文档安装并登录对应 CLI |
| 之前能用的「千问 / 阿里云余额」也失效了 | 两处共用同一组 RAM 密钥，改/清一处同时影响两处 | 两处统一为同一对有效凭据；重新保存后分别刷新 |
| 刷新无数据 / 超时 | 网络问题、系统时间偏差，或刚授权未生效 | 检查网络与代理；同步系统时间；等 1–2 分钟后再点刷新 |

**判断权限是否生效的小技巧：**

- 出现 `BailianGateway.Team.NotAuthorised` → 问题在 **Token Plan 权限 / 百炼控制台账号管理授权**；
- 面板出现「获取百炼临时令牌失败…」并且能拿到 403 `GenerateCLIAccessToken` → 问题在 **4.2 自定义策略**；
- `SignatureDoesNotMatch` → 一定是 **密钥本身** 的问题（不是权限）。

---

## 8. 安全与维护

- **最小权限**：只授予只读策略和 `modelstudio:GenerateCLIAccessToken` 这一个动作即可；不要为了方便给 `AdministratorAccess`。
- **只用 RAM 子账号的 AK**：不要为主账号创建 AccessKey。
- **Security Token 仅用于 STS 临时凭证**：STS 有过期时间，不适合需要长期定时刷新的额度查询；长期 RAM AK 更省事，但请妥善保管并定期轮换。
- **轮换步骤**：RAM 控制台 → 目标用户 → 认证管理 → AccessKey → **创建新 AccessKey** → 在插件里更新 → 确认刷新正常 → 回到 RAM **禁用**并**删除旧 AccessKey**。
- **泄露处理**：一旦 AK/SK 出现在截图、群聊、仓库或工单里，立即到 RAM 控制台禁用/删除该 AccessKey，再创建新的一对并更新到插件。
- **不要把真实值贴进文档**：本文全部使用占位符；插件凭据文件（如 `%USERPROFILE%\.dsh\.credentials.yaml`）也不要提交到仓库或外发。

---

## 9. 附：插件查询链路（排错参考）

1. 插件用 AK/SK 做 ACS3-HMAC-SHA256 签名，请求：
   `https://modelstudio.cn-beijing.aliyuncs.com/modelstudio/cli/generateAccessToken`
   （Action：`GenerateCLIAccessToken`，Version：`2026-02-10`）→ 得到临时 `cliAccessToken`。
2. 携带临时令牌请求：
   `https://bailian-cs.console.aliyun.com/cli/api.json?action=BroadScopeAspnGateway&product=sfm_bailian&api=zeldaHttp.apikeyMgr./tokenplan/personal/api/v2/usage`
   → 返回 `per1MonthPercentage`、`per1MonthResetTime`、`per1MonthUsedCredits`、`per1MonthTotalCredits` 等字段。
3. 插件解析并展示：已用比例与重置时间；月已用/总额齐全时显示 Credits。

- 第 1 步失败 → 面板「获取百炼临时令牌失败，请检查 RAM 密钥、STS 有效期和系统时间。」；
- 第 2 步失败 → 权限类报错（回到第 4 章补权限）；
- `per1MonthPercentage` 是 0–1 的比例，×100 才是百分比。

---

## 10. 官方文档链接（核对用）

| 文档 | 链接 |
|------|------|
| Token Plan：权限与使用范围（RAM 子账号授权、三大类权限） | https://help.aliyun.com/zh/model-studio/token-plan-permissions-and-usage |
| 百炼权限管理总览（账号管理、业务空间管理员、BSS 账单权限） | https://help.aliyun.com/zh/model-studio/permission-management-overview |
| 百炼 RAM 权限（系统策略清单与说明） | https://help.aliyun.com/zh/model-studio/bailian-ram-permission |
| `AliyunBailianFullAccess` 策略内容 | https://help.aliyun.com/zh/ram/developer-reference/aliyunbailianfullaccess |
| RAM：创建 RAM 用户 | https://help.aliyun.com/zh/ram/user-guide/create-a-ram-user |
| RAM：创建 AccessKey | https://help.aliyun.com/zh/ram/user-guide/create-an-accesskey-pair |
| RAM：为 RAM 用户授权 | https://help.aliyun.com/zh/ram/user-guide/grant-permissions-to-the-ram-user |
| RAM：使用 AccessKey 进行程序化调用（快速入门） | https://help.aliyun.com/zh/ram/product-overview/quick-start-create-and-use-accesskey-pairs-for-programmatic-calls |
| 费用中心 RAM 权限（`AliyunBSSReadOnlyAccess` 等） | https://help.aliyun.com/zh/user-center/ram-policies-for-billing-management |
| 百炼错误码（`BailianGateway.Team.NotAuthorised` 等） | https://www.alibabacloud.com/help/zh/model-studio/error-code |
| dsh-cost-meter 插件仓库 | https://github.com/Han-1413141/dsh-cost-meter |
| dsh-cost-meter 千问额度说明（插件文档 `docs/qwen-cli-quota.md`） | 本机：`https://github.com/Han-1413141/dsh-cost-meter/blob/master/docs/qwen-cli-quota.md` |

> 核对日期：2026-12-27。阿里云控制台菜单与策略名称可能调整，以官方文档及控制台实际显示为准。
