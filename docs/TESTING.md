# 测试说明

## 运行

```sh
cd "$DSH_HOME/dsh-go/plugins/dsh-go-bailian-plan"
npm test
```

测试完全离线，不联网、不使用真实 AccessKey。会用 mock fetch 模拟：

- 令牌接口的 ACS3 签名请求和短期令牌；
- usage 接口的 Bearer 令牌、响应解析和错误映射；
- 超时、响应体卡住、重定向、错误 JSON、超出大小限制的响应；
- 5 分钟定时器、回合结束刷新、缓存和并发请求；
- 统一 `planPanel` 的清单（唯一面板、三个入口同名、四个 placement）、用量 + AccessKey 视图、保存前验证、验证失败不覆盖、清除和旧版降级，以及凭据更新后的即时刷新；
- 状态条/弹层的显示文案、24 字边界和错误提示。

如果本机存在 `$DSH_HOME/skills/dsh-go-plugin/kit/lib/testing.js`，还会用 dsh-go 测试宿主覆盖缓存、`turn.completed`、外部后端忽略、慢请求与回合结束竞态、缺失凭据/鉴权失败等集成场景；否则只运行纯离线部分。

官方清单/视图检查：

```sh
node "$DSH_HOME/skills/dsh-go-plugin/kit/bin/check.mjs" . --load --lang zh
```

## 用例矩阵

### 正常路径

| 编号 | 场景 | 预期 |
|---|---|---|
| N1 | 月窗口 `percentage=0.03, used=600, total=20000` | 解析 3/600/20000；状态条 `百炼 ⠀3.0% ⠀600.00/20k`（U+2800 空位）；弹层 600/20,000 |
| N2 | 英文 locale | 状态条 `Bailian ⠀3.0% ⠀600.00/20k` |
| N3 | 令牌 + usage 成功 | 2 次请求；令牌请求带 ACS3 签名头；usage 请求带 `Bearer` |
| N4 | 状态条成功后 60 秒内打开弹层 | 弹层复用缓存，不增加 usage 请求 |
| N5 | 定时器推进 5 分钟，数据 100→150 | 共享定时器触发，usage 请求 1→2，状态条更新 |
| N6 | `turn.completed`（backend=dsh） | 当前 feed 刷新；回合后重新订阅取新值 |
| N7 | 令牌响应 `code:200`；usage 外层 `meta.success=false` | 正常解析，不误判失败 |
| N8 | 统一面板视图与初始数据 | 只有 `planPanel`；标题为「百炼 Token Plan」；含 `session.tab`/`features`/`plugin`/`chat.panel`；同时作用量和两个必填字段；状态「已保存」；数据不含真实 ID/Secret |
| N9 | 面板保存（验证成功） | 先发 1 次验证查询；读取成功后才写入 ID/Secret、清掉旧 STS；回传 patch 和 toast，不回显 Secret |
| N10 | 面板清除 | 删除 ID、Secret 和 STS；状态变为「未设置」 |
| N11 | 状态条活动时更新 AccessKey 凭据 | `credentials/reference-updated` 后立即刷新，下一次请求使用新 AccessKey；无关引用不触发 |

### 边界与极端值

| 编号 | 场景 | 预期 |
|---|---|---|
| B1 | `99.96%` / `120%` | 显示 `99.9%` / `100.0%` |
| B2 | 月窗口无百分比、周窗口 50%，月数值 100/400 | 月窗口算 `25.0% 100.00/400`，不混用周百分比 |
| B3 | 负数 Credits、0/0、数字字符串、只有周窗口 | 负数忽略；0/0 可显示；字符串解析；周窗口兜底 |
| B4 | `1,000.88 / 20,000` | 状态条 `1.00k/20k`，共 19 个码点，完整显示；弹层完整 |
| B5 | 300 KB 响应、`Content-Length: 999999` | `invalid`，不整段读入 |
| B6 | 缺少全部额度字段 | `invalid` |
| B7 | 超大数字 | 不抛错；分级缩写为 k/M/B，极端大数仍可能由 App 截断 |
| B8 | App 空白归一化 | U+2800 空位保留，样例 ≤24 字 |
| B9 | 旧 App 不支持 `form`/`textField` | 统一面板的设置区降级为状态和警告，不显示表单 |

### 异常与错误处理

| 编号 | 场景 | 预期 |
|---|---|---|
| E1 | 无 AccessKey、无环境变量 | 不请求；`missing`；状态条含「未配置 AccessKey」 |
| E2 | 令牌接口 401 | `auth`；状态条含「鉴权失败」 |
| E2b | 令牌接口 403（RAM 缺 `modelstudio:GenerateCLIAccessToken`） | `permission`；状态条含「权限」 |
| E3 | usage 接口 403 | `permission`；状态条含「权限」 |
| E4 | usage 网关返回登录失败 | `permission` |
| E5 | 令牌响应缺少 token | `auth`，不请求 usage |
| E6 | 302 重定向 | `redirect`，不跟随 |
| E7 | 响应不是 JSON | `invalid` |
| E8 | 响应体永不结束 | 超时内返回 `network`，不挂死 |
| E9 | 外部 signal 取消 | `aborted` |
| E10 | 定时刷新失败但有旧值 | 保留旧值并 `tone=warn` |
| E11 | 统一面板只填一项 | 不发验证请求，不写入凭据，返回提示 |
| E12 | 统一面板验证失败（401） | 原 ID/Secret 不变，不发 usage 请求，不回传 patch |

### 并发 / 重复 / 幂等

| 编号 | 场景 | 预期 |
|---|---|---|
| C1 | 状态条与弹层同时首订阅 | 共享一次 usage 请求 |
| C2 | usage 请求进行中触发回合结束 | 旧 epoch 结果不显示，最终新值；2 次 usage |
| C3 | 回合结束后取消再订阅 | 首帧强制取新值 |
| C4 | 外部后端 `turn.completed` | 不刷新 |
| C5 | 定时器触发后 stop；重复 stop | 停止后不再刷新，不报错 |

## 最容易漏的测试与风险

1. **错误分类**：缺凭据、鉴权、权限不足都只显示「查询失败」会掩盖配置问题。
2. **回合结束与在途请求竞态**：旧结果晚到会闪现旧百分比；需要 epoch 丢弃。
3. **重订阅缓存**：回合在未订阅时结束，重新打开不应复用旧缓存。
4. **定时器/停止幂等**：重复 stop 或停止后仍刷新会浪费请求。
5. **空白与 24 码点边界**：App 压缩连续空白，U+2800 空位和缩写单位会占码点；超长由 App 截断。
6. **旧桥接兼容**：没有 `onEvent` 或 `presentation: "sheet"` 的旧 App 应退化而不是崩溃。
7. **统一面板的密钥边界**：dsh-go 的 `textField` 不支持密码模式，因此真实 AccessKey 不能出现在面板 data、patch、toast 或日志里；保存前验证失败时不能覆盖已有凭据；STS 不通过这个面板输入。改动后要同时跑面板集成用例和官方检查器。

## 未自动化范围

- Flutter 真实界面布局、系统后台冻结、真实网络/证书、阿里云上游接口变更。
- 真实账号的权限最小化与密钥轮换需要使用者自行验证。
- 长期运行下的内存/电量曲线未做压力测试。
