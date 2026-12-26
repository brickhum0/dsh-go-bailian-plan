# 架构与数据流

## 组件

| 文件 | 职责 |
|---|---|
| `lib/index.js` | dsh-go 原生插件入口：注册 `composer.strip` 状态条和 `planPanel` sheet 面板；维护共享定时器、回合监听、缓存 epoch、AbortController 和 feed 生命周期 |
| `lib/bailian.js` | 读取凭据、ACS3-HMAC-SHA256 签名、申请临时 CLI 令牌、查询个人版 Token Plan usage、限长读取响应和错误分类 |
| `lib/view.js` | 状态条/弹层文案、同一窗口的百分比计算、错误提示、24 字边界与 U+2800 空位 |
| `scripts/smoke.mjs` | 离线功能测试；在找到 dsh-go 测试宿主时还会运行集成测试 |

## 查询链路

1. 从 DSH 凭据服务读取 `ALIBABA_CLOUD_ACCESS_KEY_ID`、`ALIBABA_CLOUD_ACCESS_KEY_SECRET` 和可选的 `ALIBABA_CLOUD_SECURITY_TOKEN`；服务不可用时回退到同名环境变量。
2. 向 `https://modelstudio.cn-beijing.aliyuncs.com/modelstudio/cli/generateAccessToken` 发起 POST，使用 ACS3-HMAC-SHA256 签名，Action 为 `GenerateCLIAccessToken`，版本 `2026-02-10`。
3. 用返回的短期 `cliAccessToken` 向 `https://bailian-cs.console.aliyun.com/cli/api.json?action=BroadScopeAspnGateway&product=sfm_bailian&api=...` 查询 `zeldaHttp.apikeyMgr./tokenplan/personal/api/v2/usage`。
4. 解析 `per1Month*`（月）、`per1Week*`（周）、`per5Hour*`（5 小时）三个窗口；展示层始终从同一个主窗口取百分比、已用值和总值。

`GenerateCLIAccessToken` 返回的令牌只在内存中用于本次请求，不写入日志或视图数据。

## 刷新、缓存与并发

- **共享定时器**：所有状态条/弹层共用一个 5 分钟 `setInterval`，停止的 feed 会从 `refreshers` 移除。
- **回合结束**：监听 `turn.completed`，只处理 `backend=dsh` 的事件；收到事件后 `epoch += 1`，旧缓存不再作为新鲜值复用，并通知当前会话的 feed 立即刷新。
- **同一 epoch 合并**：同 epoch 内并发 `load()` 复用同一个 `inflight`；旧 epoch 的在途请求完成后会重新取数。
- **状态条首帧**：`initialForce: true`，首次订阅强制取新值。
- **弹层首帧**：`initialForce: false`，可复用同一 epoch 内 60 秒内的状态条结果；回合结束后的 epoch 变化会阻止复用旧缓存。
- **迟到结果**：`load()` 返回 `{ info, epoch }`；feed 比较当前 epoch，旧 epoch 结果直接丢弃并置 `again`，避免短暂显示旧百分比。
- **取消/卸载**：`AbortController` 在插件卸载时中止在途请求；共享定时器在 effect cleanup 中清理。
- **幂等 stop**：feed 的停止函数可以重复调用，停止后不再安排刷新。

## 错误码

| code | 触发条件 | 状态条提示（中文） |
|---|---|---|
| `missing` | 没有 AccessKey ID/Secret | 百炼 未配置 AccessKey |
| `auth` | 令牌接口 401/400、未返回有效 token | 百炼 AccessKey 鉴权失败 |
| `permission` | 令牌接口 403（如缺 `modelstudio:GenerateCLIAccessToken`）、usage 接口权限失败、网关返回登录/权限失败 | 百炼 缺少 Token Plan 权限 |
| `network` | 网络失败、超时/响应体读取超时 | 百炼 网络错误 |
| `redirect` | 接口返回 3xx | 百炼 接口重定向 |
| `invalid` | 非 JSON、字段无效、响应超限 | 百炼 数据无法识别 |
| `aborted` | 外部信号取消 | 百炼 请求已取消 |

定时/手动刷新失败但保留了上次成功值时，状态条继续显示旧值并设置 `tone=warn`，避免数字消失。

## 显示约定

- 折叠态：`百炼 百分比 已用值/总值`，不显示「已用」和「Credits」；使用分级缩写，已用值固定 2 位小数、总值按 k/M/B 并去掉多余尾零，例如 `百炼 ⠀5.0% ⠀1.00k/20k`。
- 展开态：底部 sheet 只显示「已用 Credits」和「总 Credits」两块大数字。
- App 的 `nativeStripLine` 会把连续空白压缩为一个空格，所以第二个空位使用不可见的 U+2800（盲文空位）；视觉上是两个空位。
- App 的状态条上限为 24 个码点（runes）；超过时由 App 取前 23 个并加 `…`，弹层保留完整值。

## 安全边界

- 只访问两个固定的 HTTPS 主机；`redirect: 'manual'`，不向重定向目标转发凭据。
- 响应体按 256 KiB 上限流式读取，并先检查 `Content-Length`。
- 不把 AccessKey、临时令牌、原始上游错误体写入日志、缓存或视图数据。
- 无第三方 npm 依赖，运行时只用 Node.js 内置模块。
- 凭据只从 DSH 凭据服务/环境变量读取；插件目录和测试脚本不含真实凭据。

## 已知限制

- 个人版 usage 的 console 网关不是公开稳定 OpenAPI；上游调整路径或字段时，需要更新 `lib/bailian.js` 顶部常量。
- 只适用于阿里云中国站个人版（Solo）Token Plan；团队版有另外的席位查询接口。
- 额度是账号级总量，包含其它客户端/机器的使用，不只统计 dsh 内部调用。
- 回合生成期间 App 会用内置活动条占用输入框上方位置，插件状态条在回合结束后恢复。
- 如果同时启用其它插件的 `composer.strip`，App 会让它们轮流显示；可在对应插件的原生界面开关里关闭其它状态条。
