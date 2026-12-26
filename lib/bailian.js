/**
 * 阿里云百炼个人版 Token Plan 用量查询。
 *
 * 链路（参考 dsh-cost-meter / qianwen 官方 CLI 的实现）：
 *   1. 用 RAM AccessKey 以 ACS3-HMAC-SHA256 签名调用
 *      GenerateCLIAccessToken，换一枚短期 CLI 令牌；
 *   2. 用该令牌调用百炼控制台个人版接口读取 usage。
 *
 * 控制台接口不是公开的稳定 OpenAPI，上游调整后可能需要同步更新常量。
 * 所有密钥、短期令牌只在内存里用于本次请求，不写入日志与卡片数据。
 */
import { createHash, createHmac, randomUUID } from 'node:crypto'

const MODELSTUDIO_HOST = 'modelstudio.cn-beijing.aliyuncs.com'
const TOKEN_ENDPOINT = `https://${MODELSTUDIO_HOST}/modelstudio/cli/generateAccessToken`
const CONSOLE_ENDPOINT = 'https://bailian-cs.console.aliyun.com/cli/api.json'
const USAGE_API = 'zeldaHttp.apikeyMgr./tokenplan/personal/api/v2/usage'
const MAX_BODY_BYTES = 262144
const TIMEOUT_MS = 15000

export class BailianError extends Error {
  constructor(code, status) {
    super(status ? `${code} (HTTP ${status})` : code)
    this.name = 'BailianError'
    this.code = code
    this.status = status
  }
}

const sha256Hex = (value) => createHash('sha256').update(value).digest('hex')
const hmacSha256Hex = (key, value) => createHmac('sha256', key).update(value).digest('hex')
const rfc3986 = (value) => encodeURIComponent(String(value))
  .replace(/[!'()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`)
  .replace(/%7E/g, '~')

function canonicalQuery(params) {
  return Object.keys(params).sort().map((key) => `${rfc3986(key)}=${rfc3986(params[key])}`).join('&')
}

/** ACS3-HMAC-SHA256 签名，支持 GET/POST；本插件的请求体固定为空串。 */
function signAcs3({ ak, sk, sts, action, version, method, path, params = {}, contentType = 'application/json', now = new Date(), nonce = randomUUID() }) {
  const host = MODELSTUDIO_HOST
  const query = canonicalQuery(params)
  const headers = {
    'content-type': contentType,
    host,
    'x-acs-action': action,
    'x-acs-content-sha256': sha256Hex(''),
    'x-acs-date': now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    'x-acs-signature-nonce': nonce,
    'x-acs-version': version,
  }
  if (sts) headers['x-acs-security-token'] = sts
  const signedHeaders = Object.keys(headers).sort()
  const canonicalHeaders = signedHeaders.map((key) => `${key}:${headers[key].trim()}\n`).join('')
  const canonical = [method, path, query, canonicalHeaders, signedHeaders.join(';'), sha256Hex('')].join('\n')
  const signature = hmacSha256Hex(sk, `ACS3-HMAC-SHA256\n${sha256Hex(canonical)}`)
  headers.Authorization = `ACS3-HMAC-SHA256 Credential=${ak},SignedHeaders=${signedHeaders.join(';')},Signature=${signature}`
  headers.Accept = 'application/json'
  return {
    url: `https://${host}${path}${query ? `?${query}` : ''}`,
    init: { method, headers, body: method === 'POST' ? '' : undefined, redirect: 'manual' },
  }
}

/** 读取有大小上限的响应体；设置超时或外部 signal 取消时立即中止。 */
async function readBodyText(response, maxBytes, signal) {
  if (signal.aborted) throw new BailianError('aborted')
  const rawLength = response.headers?.get?.('content-length')
  const length = rawLength === null || rawLength === undefined ? NaN : Number(rawLength)
  if (Number.isFinite(length) && length > maxBytes) {
    try { await response.body?.cancel?.() } catch { /* 不读取超限响应 */ }
    throw new BailianError('invalid')
  }
  if (!response.body) return ''

  const reader = response.body.getReader()
  const chunks = []
  let total = 0
  let onAbortReject
  const aborted = new Promise((_, reject) => {
    onAbortReject = () => reject(new BailianError('aborted'))
    if (signal.aborted) onAbortReject()
    else signal.addEventListener('abort', onAbortReject, { once: true })
  })
  aborted.catch(() => {})
  const cancelReader = () => { reader.cancel().catch(() => {}) }
  if (signal.aborted) cancelReader()
  else signal.addEventListener('abort', cancelReader, { once: true })

  try {
    for (;;) {
      if (signal.aborted) throw new BailianError('aborted')
      const { done, value } = await Promise.race([reader.read(), aborted])
      if (done) break
      total += value.byteLength
      if (total > maxBytes) {
        try { await reader.cancel() } catch { /* 已经中止 */ }
        throw new BailianError('invalid')
      }
      chunks.push(value)
    }
    if (signal.aborted) throw new BailianError('aborted')
    return Buffer.concat(chunks, total).toString('utf8')
  } finally {
    signal.removeEventListener('abort', onAbortReject)
    signal.removeEventListener('abort', cancelReader)
    try { reader.releaseLock?.() } catch { /* 已释放 */ }
  }
}

async function requestJson(fetchImpl, { url, init }, { signal, timeoutMs = TIMEOUT_MS } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal
  try {
    const response = await fetchImpl(url, { ...init, signal: combined })
    if (response.status >= 300 && response.status < 400) {
      try { await response.body?.cancel?.() } catch { /* 不转发重定向响应 */ }
      throw new BailianError('redirect', response.status)
    }
    const text = await readBodyText(response, MAX_BODY_BYTES, combined)
    let body
    try {
      body = text === '' ? null : JSON.parse(text)
    } catch {
      throw new BailianError('invalid', response.status)
    }
    return { status: response.status, ok: response.ok, body }
  } catch (error) {
    if (error instanceof BailianError) {
      if (error.code === 'aborted' && !signal?.aborted) throw new BailianError('network')
      throw error
    }
    if (signal?.aborted) throw new BailianError('aborted')
    throw new BailianError('network')
  } finally {
    clearTimeout(timer)
  }
}

/** 只看已知的响应外层，避免把业务数据里嵌套的 success:false 当整体失败。 */
function failureFlag(body) {
  const candidates = [
    body,
    body?.data,
    body?.data?.DataV2,
    body?.data?.DataV2?.data,
    body?.data?.DataV2?.data?.data,
    body?.data?.data,
  ]
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object') continue
    if (candidate.successResponse === false || candidate.success === false || candidate.Success === false) {
      return String(candidate.errorCode || candidate.errorMsg || candidate.message || candidate.Message || 'failed')
    }
    if (typeof candidate.errorCode === 'string' && candidate.errorCode !== '' && candidate.errorCode !== '0') {
      return candidate.errorCode
    }
  }
  return ''
}

function findObject(value, predicate, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 8) return undefined
  if (predicate(value)) return value
  for (const child of Object.values(value)) {
    const hit = findObject(child, predicate, depth + 1)
    if (hit !== undefined) return hit
  }
  return undefined
}

async function generateCliToken(creds, { fetchImpl, signal, now, timeoutMs }) {
  const signed = signAcs3({
    ...creds, action: 'GenerateCLIAccessToken', version: '2026-02-10',
    method: 'POST', path: '/modelstudio/cli/generateAccessToken', contentType: 'application/json', now,
  })
  let result
  try {
    result = await requestJson(fetchImpl, signed, { signal, timeoutMs })
  } catch (error) {
    throw error instanceof BailianError ? error : new BailianError('network')
  }
  if (!result.ok) {
    if (result.status === 429 || result.status >= 500) throw new BailianError('network', result.status)
    if (result.status === 403) throw new BailianError('permission', result.status)
    throw new BailianError('auth', result.status)
  }
  const body = result.body
  const token = body?.cliAccessToken ?? body?.data?.cliAccessToken
  const code = body?.code ?? body?.Code
  const failed = body?.success === false || body?.successResponse === false ||
    (code !== undefined && code !== null && !['Success', '200'].includes(String(code)))
  if (failed || typeof token !== 'string' || !token.trim() || /[\r\n]/.test(token)) throw new BailianError('auth')
  return token.trim()
}

function consoleForm(api) {
  return new URLSearchParams({
    params: JSON.stringify({
      Api: api,
      V: '1.0',
      Data: {
        cornerstoneParam: {
          protocol: 'V2',
          console: 'ONE_CONSOLE',
          productCode: 'p_efm',
          switchUserType: 3,
          consoleSite: 'BAILIAN_ALIYUN',
        },
      },
    }),
    region: 'cn-beijing',
  }).toString()
}

async function callConsole(api, token, { fetchImpl, signal, timeoutMs }) {
  const url = `${CONSOLE_ENDPOINT}?action=BroadScopeAspnGateway&product=sfm_bailian&api=${encodeURIComponent(api)}`
  const result = await requestJson(fetchImpl, {
    url,
    init: {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
      body: consoleForm(api),
      redirect: 'manual',
    },
  }, { signal, timeoutMs })
  if (!result.ok) {
    if (result.status === 429 || result.status >= 500) throw new BailianError('network', result.status)
    throw new BailianError('permission', result.status)
  }
  const failure = failureFlag(result.body)
  if (failure) {
    if (/login|auth|token|permission|forbidden|denied/i.test(failure)) throw new BailianError('permission')
    throw new BailianError('invalid')
  }
  return result.body
}

const toNumber = (value) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value)
  return undefined
}

const toCredit = (value) => {
  const number = toNumber(value)
  return number !== undefined && number >= 0 ? number : undefined
}

const ratioToPercent = (value) => {
  const number = toNumber(value)
  if (number === undefined || number < 0 || number > 1) return undefined
  return number * 100
}

function parseWindow(payload, prefix) {
  const percent = ratioToPercent(payload[`${prefix}Percentage`])
  const used = toCredit(payload[`${prefix}UsedCredits`])
  const total = toCredit(payload[`${prefix}TotalCredits`])
  if (percent === undefined && used === undefined && total === undefined) return undefined
  return { percent, used, total }
}

/** 解析个人版 usage；百分比与数值保留在各自窗口里，由展示层按同一窗口取值。 */
export function parseUsage(body) {
  const raw = findObject(body, (value) =>
    value.per1MonthPercentage !== undefined ||
    value.per1MonthUsedCredits !== undefined ||
    value.per1MonthTotalCredits !== undefined ||
    value.per1WeekPercentage !== undefined ||
    value.per1WeekUsedCredits !== undefined ||
    value.per1WeekTotalCredits !== undefined ||
    value.per5HourPercentage !== undefined ||
    value.per5HourUsedCredits !== undefined ||
    value.per5HourTotalCredits !== undefined)
  if (!raw) throw new BailianError('invalid')
  const windows = {
    monthly: parseWindow(raw, 'per1Month'),
    weekly: parseWindow(raw, 'per1Week'),
    fiveHour: parseWindow(raw, 'per5Hour'),
  }
  if (!windows.monthly && !windows.weekly && !windows.fiveHour) throw new BailianError('invalid')
  return { windows }
}

async function readCredential(resolveRef, name) {
  try {
    const value = await resolveRef(name)
    return typeof value === 'string' ? value.trim() : ''
  } catch {
    return ''
  }
}

export async function fetchBailianUsage({ resolveRef, fetchImpl = fetch, signal, now = new Date(), timeoutMs = TIMEOUT_MS }) {
  const [id, secret, sts] = await Promise.all([
    readCredential(resolveRef, 'ALIBABA_CLOUD_ACCESS_KEY_ID'),
    readCredential(resolveRef, 'ALIBABA_CLOUD_ACCESS_KEY_SECRET'),
    readCredential(resolveRef, 'ALIBABA_CLOUD_SECURITY_TOKEN'),
  ])
  if (!id || !secret) throw new BailianError('missing')
  const creds = { ak: id, sk: secret, sts: sts || '' }
  const token = await generateCliToken(creds, { fetchImpl, signal, now, timeoutMs })
  const usage = await callConsole(USAGE_API, token, { fetchImpl, signal, timeoutMs }).then(parseUsage)
  return { usage, fetchedAt: now.getTime() }
}
