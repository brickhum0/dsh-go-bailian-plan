/**
 * 功能测试：正常路径、边界、错误处理、并发/重复/幂等。
 * 全部离线，不联网、不使用真实密钥；集成段使用 dsh-go 测试宿主。
 */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { mock as nodeMock } from 'node:test'
import { BailianError, fetchBailianUsage, parseUsage } from '../lib/bailian.js'
import {
  buildPanelView,
  panelData,
  panelPlaceholder,
  stripError,
  stripLoading,
  stripSuccess,
} from '../lib/view.js'

const GAP = ' \u2800'
const pluginDir = fileURLToPath(new URL('..', import.meta.url))
const jsonResponse = (value, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } })
const usageEnvelope = (payload) => ({
  successResponse: true,
  data: { success: true, DataV2: { data: { data: payload } } },
})
const monthly = (overrides = {}) => ({
  per1MonthPercentage: 0.03,
  per1MonthUsedCredits: 600,
  per1MonthTotalCredits: 20000,
  ...overrides,
})
const creds = {
  ALIBABA_CLOUD_ACCESS_KEY_ID: 'TEST-AK',
  ALIBABA_CLOUD_ACCESS_KEY_SECRET: 'TEST-SK',
}
const resolveCreds = async (name) => creds[name] ?? ''

// ── N/B：解析、文案、边界 ─────────────────────────────────────────────────

const usage = parseUsage(usageEnvelope(monthly()))
assert.equal(usage.windows.monthly.used, 600)
assert.equal(usage.windows.monthly.total, 20000)
assert.equal(usage.windows.monthly.percent, 3)
assert.equal('usedPercent' in usage, false)

const negative = parseUsage(usageEnvelope({
  per1MonthPercentage: 0.05,
  per1MonthUsedCredits: -5,
  per1MonthTotalCredits: 100,
}))
assert.equal(negative.windows.monthly.used, undefined)
assert.equal(negative.windows.monthly.total, 100)
assert.throws(() => parseUsage({}), (error) => error instanceof BailianError && error.code === 'invalid')

const numericStrings = parseUsage(usageEnvelope({
  per1MonthPercentage: '0.5',
  per1MonthUsedCredits: '100',
  per1MonthTotalCredits: '200',
}))
assert.equal(numericStrings.windows.monthly.percent, 50)
assert.equal(numericStrings.windows.monthly.used, 100)

const weeklyOnly = parseUsage(usageEnvelope({
  per1WeekPercentage: 0.5,
  per1WeekUsedCredits: 10,
  per1WeekTotalCredits: 100,
}))
assert.equal(weeklyOnly.windows.monthly, undefined)
assert.equal(weeklyOnly.windows.weekly.total, 100)

const zero = parseUsage(usageEnvelope({
  per1MonthPercentage: 0,
  per1MonthUsedCredits: 0,
  per1MonthTotalCredits: 0,
}))
assert.equal(zero.windows.monthly.total, 0)

const info = { usage }
const strip = stripSuccess(info, true)
assert.equal(strip.text, ['百炼', '3.0%', '600.00/20k'].join(GAP))
assert.equal(strip.text.replace(/\s+/g, ' ').trim(), ['百炼', '3.0%', '600.00/20k'].join(GAP))
assert.ok(strip.text.length <= 24)
assert.equal(stripSuccess(info, false).text, ['Bailian', '3.0%', '600.00/20k'].join(GAP))
assert.equal(stripSuccess(info, true, { stale: true }).tone, 'warn')
assert.match(stripLoading(true).text, /查询中/)
assert.equal(stripError(true).tone, 'warn')

assert.match(stripError(true, 'missing').text, /AccessKey/)
assert.match(stripError(true, 'auth').text, /鉴权/)
assert.match(stripError(true, 'permission').text, /权限/)
assert.match(stripError(false, 'network').text, /network/)
assert.match(stripError(true, 'unknown').text, /查询失败/)

// 月窗口没有百分比时，不能用周百分比配月数值。
const mixed = { usage: { windows: { monthly: { used: 100, total: 400 }, weekly: { percent: 50, used: 50, total: 100 } } } }
assert.equal(stripSuccess(mixed, true).text, ['百炼', '25.0%', '100.00/400'].join(GAP))

// 99.96% 不能显示成 100.0%，超过 100% 要钳制。
const nearlyFull = { usage: { windows: { monthly: { used: 9996, total: 10000, percent: 99.96 } } } }
assert.match(stripSuccess(nearlyFull, true).text, /99\.9%/)
const overFull = { usage: { windows: { monthly: { used: 100, total: 100, percent: 120 } } } }
assert.match(stripSuccess(overFull, true).text, /100\.0%/)

// 0 额度、周窗口兜底、超长数字。
assert.match(stripSuccess({ usage: zero }, true).text, /0\.0%/)
assert.equal(stripSuccess({ usage: weeklyOnly }, true).text, ['百炼', '50.0%', '10.00/100'].join(GAP))
const huge = stripSuccess({ usage: { windows: { monthly: { used: 1234567.89, total: 999999999, percent: 99 } } } }, true)
assert.equal(huge.text, ['百炼', '99.0%', '1.23M/1B'].join(GAP))
assert.equal(stripSuccess({ usage: { windows: { monthly: { used: 0, total: 20000, percent: 0 } } } }, true).text,
  ['百炼', '0.0%', '0.00/20k'].join(GAP))
assert.equal(stripSuccess({ usage: { windows: { monthly: { used: 12345.67, total: 100000, percent: 12.3 } } } }, true).text,
  ['百炼', '12.3%', '12.35k/100k'].join(GAP))

// 分级缩写的 24 字边界：1,000.88/20,000 现在压成 1.00k/20k，展开态仍保留完整值。
const boundaryInfo = { usage: { windows: { monthly: { used: 1000.88, total: 20000, percent: 5 } } } }
const boundary = stripSuccess(boundaryInfo, true)
assert.equal(boundary.text, ['百炼', '5.0%', '1.00k/20k'].join(GAP))
assert.ok([...boundary.text].length <= 24)
assert.equal(panelData(boundaryInfo).usedLine, '1,000.88')
assert.equal(panelData(boundaryInfo).totalLine, '20,000')

const panel = panelData(info)
assert.equal(panel.usedLine, '600')
assert.equal(panel.totalLine, '20,000')
assert.deepEqual(panelPlaceholder(), { usedLine: '—', totalLine: '—' })
for (const zh of [true, false]) {
  const view = buildPanelView(zh)
  assert.equal(view.v, 2)
  assert.equal(view.type, 'stack')
  assert.equal(view.children[0].type, 'row')
  assert.equal(view.children[0].children.length, 2)
  assert.equal(view.children[0].children[0].type, 'metric')
  assert.ok(Buffer.byteLength(JSON.stringify(view)) <= 12288, 'panel view must fit the view budget')
}

// ── N/E/B：请求、超时、大小限制、错误映射 ─────────────────────────────────

await assert.rejects(
  () => fetchBailianUsage({ resolveRef: async () => '', fetchImpl: async () => { throw new Error('must not fetch') } }),
  (error) => error instanceof BailianError && error.code === 'missing',
)

const calls = []
const successFetch = async (url, init) => {
  calls.push({ url: String(url), init })
  if (String(url).includes('/generateAccessToken')) return jsonResponse({ cliAccessToken: 'tok' })
  if (String(url).includes('bailian-cs.console.aliyun.com')) {
    assert.equal(init.headers.authorization, 'Bearer tok')
    return jsonResponse(usageEnvelope(monthly()))
  }
  throw new Error(`unexpected URL ${url}`)
}
const fetched = await fetchBailianUsage({ resolveRef: resolveCreds, fetchImpl: successFetch, timeoutMs: 1000 })
assert.equal(fetched.usage.windows.monthly.total, 20000)
assert.equal(calls.length, 2)
assert.match(calls[0].init.headers.Authorization, /^ACS3-HMAC-SHA256 Credential=TEST-AK,SignedHeaders=/)

const codeFetch = async (url) => {
  if (String(url).includes('/generateAccessToken')) return jsonResponse({ code: 200, cliAccessToken: 'tok' })
  return jsonResponse(usageEnvelope(monthly()))
}
const codeResult = await fetchBailianUsage({ resolveRef: resolveCreds, fetchImpl: codeFetch, timeoutMs: 1000 })
assert.equal(codeResult.usage.windows.monthly.total, 20000)

const nestedMetaFetch = async (url) => {
  if (String(url).includes('/generateAccessToken')) return jsonResponse({ cliAccessToken: 'tok' })
  return jsonResponse({
    successResponse: true,
    data: { success: true, meta: { success: false }, DataV2: { data: { data: monthly() } } },
  })
}
const nestedMeta = await fetchBailianUsage({ resolveRef: resolveCreds, fetchImpl: nestedMetaFetch, timeoutMs: 1000 })
assert.equal(nestedMeta.usage.windows.monthly.total, 20000)

const redirectFetch = async (url) => {
  if (String(url).includes('/generateAccessToken')) return jsonResponse({ cliAccessToken: 'tok' })
  return new Response('', { status: 302, headers: { location: 'https://example.invalid/' } })
}
await assert.rejects(
  () => fetchBailianUsage({ resolveRef: resolveCreds, fetchImpl: redirectFetch, timeoutMs: 1000 }),
  (error) => error instanceof BailianError && error.code === 'redirect',
)

const failFetch = async (url) => {
  if (String(url).includes('/generateAccessToken')) return jsonResponse({ cliAccessToken: 'tok' })
  return jsonResponse({ data: { success: false, errorCode: 'BailianGateway.Login.NotLogined' } })
}
await assert.rejects(
  () => fetchBailianUsage({ resolveRef: resolveCreds, fetchImpl: failFetch, timeoutMs: 1000 }),
  (error) => error instanceof BailianError && error.code === 'permission',
)

const token401Fetch = async () => jsonResponse({ message: 'bad' }, 401)
await assert.rejects(
  () => fetchBailianUsage({ resolveRef: resolveCreds, fetchImpl: token401Fetch, timeoutMs: 1000 }),
  (error) => error instanceof BailianError && error.code === 'auth',
)

const token403Fetch = async () => jsonResponse({
  code: 'NoPermission',
  message: 'You are not authorized to perform this action.',
}, 403)
await assert.rejects(
  () => fetchBailianUsage({ resolveRef: resolveCreds, fetchImpl: token403Fetch, timeoutMs: 1000 }),
  (error) => error instanceof BailianError && error.code === 'permission',
)

const usage403Fetch = async (url) => {
  if (String(url).includes('/generateAccessToken')) return jsonResponse({ cliAccessToken: 'tok' })
  return jsonResponse({ message: 'forbidden' }, 403)
}
await assert.rejects(
  () => fetchBailianUsage({ resolveRef: resolveCreds, fetchImpl: usage403Fetch, timeoutMs: 1000 }),
  (error) => error instanceof BailianError && error.code === 'permission',
)

const noTokenFetch = async (url) => {
  if (String(url).includes('/generateAccessToken')) return jsonResponse({ message: 'no token' })
  throw new Error('usage must not be called')
}
await assert.rejects(
  () => fetchBailianUsage({ resolveRef: resolveCreds, fetchImpl: noTokenFetch, timeoutMs: 1000 }),
  (error) => error instanceof BailianError && error.code === 'auth',
)

const badJsonFetch = async (url) => {
  if (String(url).includes('/generateAccessToken')) return jsonResponse({ cliAccessToken: 'tok' })
  return new Response('not-json', { status: 200 })
}
await assert.rejects(
  () => fetchBailianUsage({ resolveRef: resolveCreds, fetchImpl: badJsonFetch, timeoutMs: 1000 }),
  (error) => error instanceof BailianError && error.code === 'invalid',
)

const bigFetch = async (url) => {
  if (String(url).includes('/generateAccessToken')) return jsonResponse({ cliAccessToken: 'tok' })
  return new Response('x'.repeat(300000), { status: 200 })
}
await assert.rejects(
  () => fetchBailianUsage({ resolveRef: resolveCreds, fetchImpl: bigFetch, timeoutMs: 1000 }),
  (error) => error instanceof BailianError && error.code === 'invalid',
)

const bigHeaderFetch = async (url) => {
  if (String(url).includes('/generateAccessToken')) return jsonResponse({ cliAccessToken: 'tok' })
  return new Response('{}', { status: 200, headers: { 'content-length': '999999' } })
}
await assert.rejects(
  () => fetchBailianUsage({ resolveRef: resolveCreds, fetchImpl: bigHeaderFetch, timeoutMs: 1000 }),
  (error) => error instanceof BailianError && error.code === 'invalid',
)

// 响应头发完但响应体永不结束：必须在 timeoutMs 内返回，不能挂住。
const hangingBody = new ReadableStream({ start() { /* 故意不 close */ } })
const hangFetch = async (url) => {
  if (String(url).includes('/generateAccessToken')) return jsonResponse({ cliAccessToken: 'tok' })
  return new Response(hangingBody, { status: 200, headers: { 'content-type': 'application/json' } })
}
const hangStarted = Date.now()
await assert.rejects(
  () => fetchBailianUsage({ resolveRef: resolveCreds, fetchImpl: hangFetch, timeoutMs: 80 }),
  (error) => error instanceof BailianError && error.code === 'network',
)
assert.ok(Date.now() - hangStarted < 1500, 'hanging body must time out quickly')

const abortController = new AbortController()
abortController.abort()
await assert.rejects(
  () => fetchBailianUsage({
    resolveRef: resolveCreds,
    fetchImpl: async (url) => String(url).includes('/generateAccessToken')
      ? jsonResponse({ cliAccessToken: 'tok' })
      : jsonResponse(usageEnvelope(monthly())),
    signal: abortController.signal,
    timeoutMs: 1000,
  }),
  (error) => error instanceof BailianError && error.code === 'aborted',
)

// ── 集成：缓存、定时器、回合结束、并发、错误提示 ───────────────────────────

const kitFile = fileURLToPath(new URL('../../../../skills/dsh-go-plugin/kit/lib/testing.js', import.meta.url))
if (existsSync(kitFile)) {
  const { createTestHost } = await import(pathToFileURL(kitFile).href)
  const originalFetch = globalThis.fetch
  const waitFor = async (check, timeoutMs = 3000) => {
    const started = Date.now()
    while (!check()) {
      if (Date.now() - started > timeoutMs) throw new Error('timed out waiting for feed')
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
  }
  const defaultCredentials = {
    resolve: async (name) => {
      const values = { ALIBABA_CLOUD_ACCESS_KEY_ID: 'TEST-AK', ALIBABA_CLOUD_ACCESS_KEY_SECRET: 'TEST-SK' }
      return values[name] ? { value: values[name] } : undefined
    },
  }
  const makeMock = (getPayload) => {
    const counts = { token: 0, usage: 0 }
    const fetchImpl = async (url, init) => {
      if (String(url).includes('/generateAccessToken')) {
        counts.token += 1
        assert.match(String(init.headers.Authorization), /^ACS3-HMAC-SHA256 Credential=TEST-AK,SignedHeaders=/)
        return jsonResponse({ cliAccessToken: 'mock-token' })
      }
      if (String(url).includes('bailian-cs.console.aliyun.com')) {
        counts.usage += 1
        assert.equal(init.headers.authorization, 'Bearer mock-token')
        return jsonResponse(usageEnvelope(getPayload()))
      }
      throw new Error(`unexpected URL ${url}`)
    }
    return { fetchImpl, counts }
  }
  const withPlugin = async ({ fetchImpl, credentials = defaultCredentials }, fn) => {
    const previous = globalThis.fetch
    globalThis.fetch = fetchImpl
    let host
    try {
      host = createTestHost({ dir: pluginDir, services: { credentials } })
      const mod = await import(pathToFileURL(resolve(pluginDir, 'lib/index.js')).href)
      await mod.apply(host.ctx, {})
      return await fn(host)
    } finally {
      host?.dispose?.()
      globalThis.fetch = previous
    }
  }

  // 正常：首次订阅、面板复用同回合缓存。
  {
    const mock = makeMock(() => monthly({ per1MonthPercentage: 0.5, per1MonthUsedCredits: 100, per1MonthTotalCredits: 200 }))
    await withPlugin({ fetchImpl: mock.fetchImpl }, async (host) => {
      const stripFeed = host.subscribe('planStrip', { sessionId: 'n1' })
      await waitFor(() => stripFeed.history.some((entry) => entry.text?.includes('100.00/200')))
      assert.equal(mock.counts.usage, 1)
      const panelFeed = host.subscribe('planPanel', { sessionId: 'n1' })
      await waitFor(() => panelFeed.history.some((entry) => entry.usedLine === '100'))
      assert.equal(mock.counts.usage, 1, 'panel should reuse the fresh strip cache')
      panelFeed.stop()
      stripFeed.stop()
    })
  }

  // 并发：状态条和弹层同时首订阅只发一轮 usage 请求。
  {
    const mock = makeMock(() => monthly({ per1MonthPercentage: 0.5, per1MonthUsedCredits: 100, per1MonthTotalCredits: 200 }))
    await withPlugin({ fetchImpl: mock.fetchImpl }, async (host) => {
      const stripFeed = host.subscribe('planStrip', { sessionId: 'c1' })
      const panelFeed = host.subscribe('planPanel', { sessionId: 'c1' })
      await waitFor(() => stripFeed.history.some((entry) => entry.text?.includes('100.00/200')) &&
        panelFeed.history.some((entry) => entry.usedLine === '100'))
      assert.equal(mock.counts.usage, 1)
      stripFeed.stop()
      panelFeed.stop()
    })
  }

  // 定时器：5 分钟共享定时器会刷新；停止 feed 后不再刷新（重复 stop 幂等）。
  {
    nodeMock.timers.enable({ apis: ['setInterval'] })
    try {
      let used = 100
      const mock = makeMock(() => monthly({ per1MonthPercentage: used / 200, per1MonthUsedCredits: used, per1MonthTotalCredits: 200 }))
      await withPlugin({ fetchImpl: mock.fetchImpl }, async (host) => {
        const stripFeed = host.subscribe('planStrip', { sessionId: 'timer' })
        await waitFor(() => stripFeed.history.some((entry) => entry.text?.includes('100.00/200')))
        assert.equal(mock.counts.usage, 1)
        used = 150
        nodeMock.timers.tick(5 * 60 * 1000)
        await waitFor(() => stripFeed.history.some((entry) => entry.text?.includes('150.00/200')))
        assert.equal(mock.counts.usage, 2)

        // 定时刷新失败时保留上次成功值并标黄，不让数字消失。
        const failing = { usage: 0, fetchImpl: async (url) => {
          if (String(url).includes('/generateAccessToken')) return jsonResponse({ cliAccessToken: 'tok' })
          failing.usage += 1
          return jsonResponse({ message: 'forbidden' }, 403)
        } }
        globalThis.fetch = failing.fetchImpl
        nodeMock.timers.tick(5 * 60 * 1000)
        await waitFor(() => stripFeed.history.some((entry) => entry.tone === 'warn' && entry.text?.includes('150.00/200')))
        assert.equal(failing.usage, 1)

        stripFeed.stop()
        stripFeed.stop()
        nodeMock.timers.tick(5 * 60 * 1000)
        await new Promise((resolve) => setTimeout(resolve, 50))
        assert.equal(failing.usage, 1, 'stopped feed must not schedule refreshes')
      })
    } finally {
      nodeMock.timers.reset()
    }
  }

  // 回合结束：旧缓存失效，重新订阅必须取新值。
  {
    const first = makeMock(() => monthly({ per1MonthPercentage: 0.5, per1MonthUsedCredits: 100, per1MonthTotalCredits: 200 }))
    await withPlugin({ fetchImpl: first.fetchImpl }, async (host) => {
      const stripFeed = host.subscribe('planStrip', { sessionId: 'turn' })
      await waitFor(() => stripFeed.history.some((entry) => entry.text?.includes('100.00/200')))
      stripFeed.stop()
      const second = makeMock(() => monthly({ per1MonthPercentage: 0.75, per1MonthUsedCredits: 150, per1MonthTotalCredits: 200 }))
      globalThis.fetch = second.fetchImpl
      await host.triggerLifecycleEvent('turn.completed', {
        scope: { sessionId: 'turn', backend: 'dsh' },
        reason: 'completed',
      })
      const afterTurn = host.subscribe('planStrip', { sessionId: 'turn' })
      await waitFor(() => afterTurn.history.some((entry) => entry.text?.includes('150.00/200')))
      assert.equal(second.counts.usage, 1, 'a re-subscribe after turn must fetch fresh data')
      afterTurn.stop()
    })
  }

  // 外部后端的 turn.completed 不应刷新。
  {
    const mock = makeMock(() => monthly({ per1MonthPercentage: 0.5, per1MonthUsedCredits: 100, per1MonthTotalCredits: 200 }))
    await withPlugin({ fetchImpl: mock.fetchImpl }, async (host) => {
      const stripFeed = host.subscribe('planStrip', { sessionId: 'external' })
      await waitFor(() => stripFeed.history.some((entry) => entry.text?.includes('100.00/200')))
      const before = mock.counts.usage
      await host.triggerLifecycleEvent('turn.completed', {
        scope: { sessionId: 'external', backend: 'external' },
        reason: 'completed',
      })
      await new Promise((resolve) => setTimeout(resolve, 50))
      assert.equal(mock.counts.usage, before)
      stripFeed.stop()
    })
  }

  // 回合在请求进行中结束：旧 epoch 结果不能显示，最终必须是新值。
  {
    let usageCalls = 0
    let releaseFirst
    let markStarted
    const started = new Promise((resolve) => { markStarted = resolve })
    const fetchImpl = async (url) => {
      if (String(url).includes('/generateAccessToken')) return jsonResponse({ cliAccessToken: 'tok' })
      usageCalls += 1
      if (usageCalls === 1) {
        markStarted()
        await new Promise((resolve) => { releaseFirst = resolve })
        return jsonResponse(usageEnvelope(monthly({ per1MonthPercentage: 0.5, per1MonthUsedCredits: 100, per1MonthTotalCredits: 200 })))
      }
      return jsonResponse(usageEnvelope(monthly({ per1MonthPercentage: 0.75, per1MonthUsedCredits: 150, per1MonthTotalCredits: 200 })))
    }
    await withPlugin({ fetchImpl }, async (host) => {
      const stripFeed = host.subscribe('planStrip', { sessionId: 'slow' })
      await started
      await host.triggerLifecycleEvent('turn.completed', {
        scope: { sessionId: 'slow', backend: 'dsh' },
        reason: 'completed',
      })
      releaseFirst()
      await waitFor(() => stripFeed.history.at(-1)?.text?.includes('150.00/200'))
      assert.equal(usageCalls, 2)
      assert.equal(stripFeed.history.some((entry) => entry.text?.includes('100.00/200')), false,
        'stale-epoch result must not be emitted')
      stripFeed.stop()
    })
  }

  // 错误：鉴权失败给可操作提示。
  {
    const fetchImpl = async (url) => {
      if (String(url).includes('/generateAccessToken')) return jsonResponse({ message: 'bad' }, 401)
      throw new Error('usage must not be called')
    }
    await withPlugin({ fetchImpl }, async (host) => {
      const stripFeed = host.subscribe('planStrip', { sessionId: 'auth' })
      await waitFor(() => stripFeed.history.length >= 2)
      assert.match(stripFeed.history.at(-1).text, /鉴权/)
      stripFeed.stop()
    })
  }

  // 错误：缺失凭据给 AccessKey 提示，且不发请求。
  {
    const envNames = ['ALIBABA_CLOUD_ACCESS_KEY_ID', 'ALIBABA_CLOUD_ACCESS_KEY_SECRET', 'ALIBABA_CLOUD_SECURITY_TOKEN']
    const savedEnv = Object.fromEntries(envNames.map((name) => [name, process.env[name]]))
    for (const name of envNames) delete process.env[name]
    try {
      let fetchCalled = false
      const fetchImpl = async () => { fetchCalled = true; throw new Error('fetch must not run') }
      await withPlugin({ fetchImpl, credentials: { resolve: async () => undefined } }, async (host) => {
        const stripFeed = host.subscribe('planStrip', { sessionId: 'missing' })
        await waitFor(() => stripFeed.history.length >= 2)
        assert.match(stripFeed.history.at(-1).text, /AccessKey/)
        stripFeed.stop()
      })
      assert.equal(fetchCalled, false)
    } finally {
      for (const name of envNames) {
        if (savedEnv[name] === undefined) delete process.env[name]
        else process.env[name] = savedEnv[name]
      }
    }
  }

  console.log('feature integration ok')
} else {
  console.log('test host not found; skipped integration')
}

console.log('smoke ok')
