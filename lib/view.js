/** 一行状态条与展开弹层的文案。数值全部来自 data.* 绑定。 */

const creditFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })
const creditsText = (value) => creditFormat.format(Math.round(value * 100) / 100)
const clampPercent = (value) => Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0))
const percentText = (value) => {
  const percent = clampPercent(value)
  const rounded = Math.round(percent * 10) / 10
  return `${(percent < 100 && rounded >= 100 ? 99.9 : rounded).toFixed(1)}%`
}

// App 的 nativeStripLine 会把连续空白压成一个空格。用「普通空格 + U+2800
// 盲文空位」当分隔，既保留两个字符宽的空隙，又不会被压掉。
const STRIP_GAP = ' \u2800'

function primaryWindow(info) {
  const windows = info?.usage?.windows
  return windows?.monthly ?? windows?.weekly ?? windows?.fiveHour
}

/** 百分比只从被选中的那个窗口计算，避免周百分比配月数值。 */
function percentOf(info) {
  const win = primaryWindow(info)
  if (!win) return undefined
  if (Number.isFinite(win.percent)) return clampPercent(win.percent)
  if (Number.isFinite(win.used) && Number.isFinite(win.total) && win.total > 0) {
    return clampPercent((win.used / win.total) * 100)
  }
  return undefined
}

/** 一行状态条（composer.strip）的初始/加载态。 */
export function stripLoading(zh) {
  return { text: zh ? '百炼 查询中…' : 'Bailian loading…', icon: 'coin' }
}

/**
 * 一行状态条：百炼 百分比 已用值/总值。
 * 折叠态不写「已用」和「Credits」；太长由 App 截断，展开弹层里有完整值。
 */
export function stripSuccess(info, zh, { stale = false } = {}) {
  const percent = percentOf(info)
  const win = primaryWindow(info)
  const hasNumbers = win && Number.isFinite(win.used) && Number.isFinite(win.total)
  let body
  if (Number.isFinite(percent)) {
    const value = hasNumbers ? `${creditsText(win.used)}/${creditsText(win.total)}` : null
    body = (zh ? '百炼' : 'Bailian') + STRIP_GAP + percentText(percent) + (value ? STRIP_GAP + value : '')
  } else {
    body = zh ? '百炼 —' : 'Bailian —'
  }
  const out = { text: body, icon: 'coin' }
  if (stale) out.tone = 'warn'
  return out
}

const ERROR_TEXT = {
  zh: {
    missing: '百炼 未配置 AccessKey',
    auth: '百炼 AccessKey 鉴权失败',
    permission: '百炼 缺少 Token Plan 权限',
    network: '百炼 网络错误',
    redirect: '百炼 接口重定向',
    invalid: '百炼 数据无法识别',
    aborted: '百炼 请求已取消',
  },
  en: {
    missing: 'Bailian no AccessKey',
    auth: 'Bailian auth failed',
    permission: 'Bailian no permission',
    network: 'Bailian network error',
    redirect: 'Bailian redirect blocked',
    invalid: 'Bailian bad response',
    aborted: 'Bailian request stopped',
  },
}

/** 一行状态条的失败态：没有可用缓存时使用，按错误码给简短提示。 */
export function stripError(zh, code) {
  const table = zh ? ERROR_TEXT.zh : ERROR_TEXT.en
  return {
    text: table[code] ?? (zh ? '百炼 查询失败' : 'Bailian query failed'),
    icon: 'coin',
    tone: 'warn',
  }
}

/** 展开弹层的数据：只放已用 Credits 与总 Credits。 */
export function panelData(info) {
  const win = primaryWindow(info)
  return {
    usedLine: win && Number.isFinite(win.used) ? creditsText(win.used) : '—',
    totalLine: win && Number.isFinite(win.total) ? creditsText(win.total) : '—',
  }
}

/** 弹层加载/失败但无缓存时的占位。 */
export function panelPlaceholder() {
  return { usedLine: '—', totalLine: '—' }
}

/** 弹层视图：只有「已用 Credits」和「总 Credits」两块大数字，和活动条的指标卡同风格。 */
export function buildPanelView(zh) {
  return {
    v: 2,
    type: 'stack',
    children: [
      {
        type: 'row',
        children: [
          { type: 'metric', label: zh ? '已用 Credits' : 'Used Credits', value: { $: 'data.usedLine' } },
          { type: 'metric', label: zh ? '总 Credits' : 'Total Credits', value: { $: 'data.totalLine' } },
        ],
      },
    ],
  }
}
