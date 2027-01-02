/** 一行状态条与展开弹层的文案。数值全部来自 data.* 绑定。 */

const creditFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })
const creditsText = (value) => creditFormat.format(Math.round(value * 100) / 100)

const COMPACT_UNITS = [
  { value: 1e9, suffix: 'B' },
  { value: 1e6, suffix: 'M' },
  { value: 1e3, suffix: 'k' },
]
const compactText = (value, fixed) => {
  const text = value.toFixed(2)
  return fixed ? text : text.replace(/\.?0+$/, '')
}
/** 折叠态分级缩写：已用值固定 2 位小数，总值最多 2 位小数并去掉多余尾零。 */
function compactCredits(value, fixed) {
  const abs = Math.abs(value)
  let index = COMPACT_UNITS.findIndex((unit) => abs >= unit.value)
  let unit = index >= 0 ? COMPACT_UNITS[index] : null
  let text = compactText(value / (unit ? unit.value : 1), fixed)
  if (Number(text) >= 1000) {
    if (index > 0) {
      index -= 1
      unit = COMPACT_UNITS[index]
      text = compactText(value / unit.value, fixed)
    } else if (index === -1) {
      unit = COMPACT_UNITS[COMPACT_UNITS.length - 1]
      text = compactText(value / unit.value, fixed)
    }
  }
  return unit ? `${text}${unit.suffix}` : text
}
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
    const value = hasNumbers ? `${compactCredits(win.used, true)}/${compactCredits(win.total, false)}` : null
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

/** 展开弹层的数据：已用 Credits、总 Credits 与用量百分比。 */
export function panelData(info) {
  const win = primaryWindow(info)
  const percent = percentOf(info)
  return {
    usedLine: win && Number.isFinite(win.used) ? creditsText(win.used) : '—',
    totalLine: win && Number.isFinite(win.total) ? creditsText(win.total) : '—',
    percentLine: Number.isFinite(percent) ? percentText(percent) : '—',
  }
}

/** 弹层加载/失败但无缓存时的占位。 */
export function panelPlaceholder() {
  return { usedLine: '—', totalLine: '—', percentLine: '—' }
}

/**
 * 「百炼 Token Plan」的统一面板：上方是用量，下方是 AccessKey 配置。
 * 三个入口（插件详情、会话插件页、全部功能）都只展示这一份视图。
 */
export function buildPanelView(zh, { canInput = true, canStore = true } = {}) {
  return {
    v: 2,
    type: 'stack',
    title: zh ? '百炼 Token Plan' : 'Bailian Plan',
    children: [
      {
        type: 'row',
        children: [
          { type: 'metric', label: zh ? '已用 Credits' : 'Used Credits', value: { $: 'data.usedLine' } },
          { type: 'metric', label: zh ? '总 Credits' : 'Total Credits', value: { $: 'data.totalLine' } },
          { type: 'metric', label: zh ? '用量百分比' : 'Usage %', value: { $: 'data.percentLine' } },
        ],
      },
      { type: 'divider' },
      ...buildAccessKeySection(zh, { canInput, canStore }),
    ],
  }
}

/** AccessKey 保存失败时给面板动作的一句提示。 */
export function credentialErrorText(zh, code) {
  const messages = zh
    ? {
        auth: 'AccessKey ID 或 Secret 不正确，未保存',
        permission: 'AccessKey 没有查询 Token Plan 的权限，未保存',
        network: '连不上阿里云，未保存',
        redirect: '阿里云接口重定向，未保存',
        invalid: '阿里云返回的数据无法识别，未保存',
        missing: 'AccessKey 未填完整，未保存',
        aborted: '已取消',
      }
    : {
        auth: 'AccessKey ID or Secret is incorrect; nothing saved',
        permission: 'AccessKey lacks Token Plan permissions; nothing saved',
        network: 'Cannot reach Alibaba Cloud; nothing saved',
        redirect: 'Alibaba Cloud redirected; nothing saved',
        invalid: 'Unexpected Alibaba Cloud response; nothing saved',
        missing: 'The AccessKey is incomplete; nothing saved',
        aborted: 'Cancelled',
      }
  return messages[code] ?? (zh ? '验证失败，未保存' : 'Verification failed; nothing saved')
}

/**
 * 面板下半段的 AccessKey 配置。dsh-go 的原生输入框没有密码模式，所以字段
 * 输入时是明文；保存动作会先验证再写入凭据库，只回传状态，不把密钥放进 data。
 */
function buildAccessKeySection(zh, { canInput, canStore }) {
  const statusMetric = {
    type: 'metric',
    label: zh ? '状态' : 'Status',
    value: { $: 'data.statusText' },
    tone: { $: 'data.statusTone' },
  }
  const where = {
    type: 'keyValue',
    items: [
      { label: 'AccessKey ID', value: { $: 'data.idText' } },
      { label: 'AccessKey Secret', value: { $: 'data.secretText' } },
      { label: zh ? '保存位置' : 'Stored in', value: { $: 'data.sourceText' } },
    ],
  }
  const intro = {
    type: 'callout',
    tone: 'info',
    text: zh
      ? '保存前会先验证 AccessKey；验证通过后写入本机凭据库，所有对话共用，状态条会立即刷新。'
      : 'The AccessKey is verified first, then saved to this device’s credential store for every conversation; the strip refreshes immediately.',
  }
  const secretNote = {
    type: 'text',
    tone: 'muted',
    text: zh
      ? '输入时会明文显示；保存后不再回显，也不会进入对话。'
      : 'The inputs are not masked; saved values are cleared and never enter the chat.',
  }
  const stsNote = {
    type: 'text',
    tone: 'muted',
    text: zh
      ? '只保存长期 RAM AccessKey；STS 临时凭据请在 DSH 凭据库中配置三项。'
      : 'Long-lived RAM AccessKeys only; configure temporary STS credentials in the DSH credential store.',
  }
  const clearNote = {
    type: 'text',
    tone: 'muted',
    text: zh
      ? '清除后，所有对话都将无法查询百炼用量。'
      : 'After clearing, no conversation can query Bailian usage.',
  }
  const clearAction = {
    type: 'actions',
    items: [{ label: zh ? '清除 AccessKey' : 'Clear AccessKey', action: 'clear', icon: 'clear' }],
  }
  if (!canInput || !canStore) {
    const warnings = []
    if (!canInput) {
      warnings.push({
        type: 'callout',
        tone: 'warn',
        text: zh
          ? '当前 App 版本不支持在面板里输入 AccessKey，请更新 dsh-go；已经保存的 AccessKey 仍可查询。'
          : 'This app version cannot take input in a panel. Update dsh-go; an already saved AccessKey keeps working.',
      })
    }
    if (!canStore) {
      warnings.push({
        type: 'callout',
        tone: 'warn',
        text: zh
          ? '当前主机没有可写的凭据存储，无法在这里保存 AccessKey。'
          : 'This host has no writable credential store, so the AccessKey cannot be saved here.',
      })
    }
    return [
      ...warnings,
      statusMetric,
      where,
      ...(canStore ? [stsNote, clearNote, clearAction] : []),
    ]
  }
  return [
    intro,
    statusMetric,
    where,
    {
      type: 'form',
      submit: 'save',
      submitLabel: zh ? '保存 AccessKey' : 'Save AccessKey',
      children: [
        {
          type: 'textField',
          label: 'AccessKey ID',
          bind: 'data.form.accessKeyId',
          required: true,
          minLength: 6,
          maxLength: 256,
          placeholder: 'LTAI…',
        },
        {
          type: 'textField',
          label: 'AccessKey Secret',
          bind: 'data.form.accessKeySecret',
          required: true,
          minLength: 6,
          maxLength: 256,
          placeholder: 'AccessKey Secret',
        },
      ],
    },
    secretNote,
    stsNote,
    clearNote,
    clearAction,
  ]
}
