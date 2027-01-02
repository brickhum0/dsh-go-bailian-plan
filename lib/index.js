import { fetchBailianUsage } from './bailian.js'
import {
  buildPanelView,
  credentialErrorText,
  panelData,
  panelPlaceholder,
  stripError,
  stripLoading,
  stripSuccess,
} from './view.js'

export const name = 'dsh-go-bailian-plan'

const ACCESS_KEY_ID_REF = 'ALIBABA_CLOUD_ACCESS_KEY_ID'
const ACCESS_KEY_SECRET_REF = 'ALIBABA_CLOUD_ACCESS_KEY_SECRET'
const SECURITY_TOKEN_REF = 'ALIBABA_CLOUD_SECURITY_TOKEN'
const CREDENTIAL_REFS = new Set([ACCESS_KEY_ID_REF, ACCESS_KEY_SECRET_REF, SECURITY_TOKEN_REF])

const STRIP_ID = 'planStrip'
const PANEL_ID = 'planPanel'
const AUTO_REFRESH_MS = 5 * 60 * 1000
const CACHE_TTL_MS = 60 * 1000

const isChinese = (locale) => !String(locale ?? '').toLowerCase().startsWith('en')

/**
 * 读取一个凭据引用的“是否已配置”和来源。状态里只放布尔值和来源名，
 * 不把 AccessKey 明文送到面板数据。
 */
async function readCredentialInfo(credentials, refName) {
  if (credentials && typeof credentials.describe === 'function') {
    try {
      const info = await credentials.describe(refName)
      if (info && typeof info === 'object' && info.configured === true) {
        return {
          configured: true,
          source: typeof info.source === 'string' ? info.source : '',
        }
      }
    } catch {
      // 继续尝试 resolve/环境变量。
    }
  }
  if (credentials && typeof credentials.resolve === 'function') {
    try {
      const hit = await credentials.resolve(refName)
      if (hit && typeof hit.value === 'string' && hit.value.trim() !== '') {
        return {
          configured: true,
          source: typeof hit.source === 'string' ? hit.source : '',
        }
      }
    } catch {
      // 读取失败时回退到环境变量。
    }
  }
  const env = process.env[refName]
  return typeof env === 'string' && env.trim() !== ''
    ? { configured: true, source: 'env' }
    : { configured: false, source: '' }
}

function credentialSourceLabel(zh, source) {
  if (source === 'env') return zh ? '环境变量' : 'Environment'
  if (source === 'file' || source === 'store') return zh ? '本机凭据库' : 'Credential store'
  return source || (zh ? '本机凭据库' : 'Credential store')
}

function credentialSourceText(zh, idInfo, secretInfo) {
  const infos = [idInfo, secretInfo].filter((info) => info.configured)
  if (infos.length === 0) return '—'
  return [...new Set(infos.map((info) => credentialSourceLabel(zh, info.source)))].join(zh ? ' + ' : ' + ')
}

/** 面板里 AccessKey 区域的数据：只描述是否已保存、保存在哪里和空表单。 */
async function buildAccessKeyData(ctx, zh) {
  let idInfo = { configured: false, source: '' }
  let secretInfo = { configured: false, source: '' }
  try {
    const credentials = ctx.get?.('credentials')
    ;[idInfo, secretInfo] = await Promise.all([
      readCredentialInfo(credentials, ACCESS_KEY_ID_REF),
      readCredentialInfo(credentials, ACCESS_KEY_SECRET_REF),
    ])
  } catch {
    // 服务读取失败时保持未配置状态。
  }
  const both = idInfo.configured && secretInfo.configured
  const any = idInfo.configured || secretInfo.configured
  return {
    configured: both,
    statusText: both ? (zh ? '已保存' : 'Saved') : any ? (zh ? '只配置了一项' : 'Only one field set') : (zh ? '未设置' : 'Not set'),
    statusTone: both ? 'good' : any ? 'warn' : 'info',
    idText: idInfo.configured ? (zh ? '已配置' : 'Configured') : (zh ? '未配置' : 'Not set'),
    secretText: secretInfo.configured ? (zh ? '已配置' : 'Configured') : (zh ? '未配置' : 'Not set'),
    sourceText: credentialSourceText(zh, idInfo, secretInfo),
    form: { accessKeyId: '', accessKeySecret: '' },
  }
}

/** 面板里的保存动作：先用新值真实查询一次，通过后再写入凭据库。 */
async function validateAccessKeyPair(id, secret, signal) {
  const resolveRef = async (refName) => {
    if (refName === ACCESS_KEY_ID_REF) return id
    if (refName === ACCESS_KEY_SECRET_REF) return secret
    return ''
  }
  await fetchBailianUsage({ resolveRef, signal, timeoutMs: 15000 })
}

/** 从 DSH 凭据库读取引用；服务不可用时退回进程环境变量。 */
async function readReference(ctx, refName) {
  const credentials = ctx.get?.('credentials')
  if (credentials && typeof credentials.resolve === 'function') {
    try {
      const hit = await credentials.resolve(refName)
      if (hit && typeof hit.value === 'string' && hit.value.trim() !== '') return hit.value.trim()
    } catch {
      // 读取失败时继续尝试环境变量。
    }
  }
  const env = process.env[refName]
  return typeof env === 'string' ? env.trim() : ''
}

export function apply(ctx) {
  ctx.inject(['dshGo'], (dshCtx) => {
    const readRef = (refName) => readReference(dshCtx, refName)
    const abort = new AbortController()
    const turnListeners = new Set()
    const refreshers = new Set()
    let disposed = false
    let cache = null
    let inflight = null
    let inflightEpoch = -1
    let epoch = 0

    /**
     * 共享取数：
     * - 回合结束会 epoch++ 并清掉缓存，之前启动的 inflight 不再复用；
     * - 非强制读取（弹层刚打开）可复用同一 epoch 内 60 秒的缓存；
     * - 同 epoch 的并发调用共享一次请求。
     */
    const load = (force) => {
      const currentEpoch = epoch
      if (!force && cache && cache.epoch === currentEpoch && Date.now() - cache.at < CACHE_TTL_MS) {
        return Promise.resolve({ info: cache.info, epoch: cache.epoch })
      }
      if (inflight) {
        if (inflightEpoch === currentEpoch) return inflight
        return inflight.catch(() => {}).then(() => load(force))
      }
      inflightEpoch = currentEpoch
      inflight = fetchBailianUsage({
        resolveRef: readRef,
        fetchImpl: fetch,
        signal: abort.signal,
        now: new Date(),
      })
        .then((info) => {
          if (epoch === currentEpoch) cache = { info, at: Date.now(), epoch: currentEpoch }
          return { info, epoch: currentEpoch }
        })
        .finally(() => {
          inflight = null
          inflightEpoch = -1
        })
      return inflight
    }

    if (typeof dshCtx.dshGo.onEvent === 'function') {
      dshCtx.dshGo.onEvent('turn.completed', (event) => {
        if (event?.scope?.backend && event.scope.backend !== 'dsh') return
        // 用量是账号级的，任意回合结束都可能改变它；让之后的首帧不能复用旧缓存。
        epoch += 1
        cache = null
        const sessionId = event?.scope?.sessionId
        for (const listener of [...turnListeners]) {
          try { listener(sessionId) } catch { /* 单个监听失败不影响其他会话 */ }
        }
      })
    }

    // 设置页保存后即时生效：App 通过凭据服务写入 AccessKey，这里收到通知后
    // 让旧缓存和旧 epoch 的请求失效，并刷新当前 feed。
    const refreshAfterCredentialChange = () => {
      epoch += 1
      cache = null
      for (const refresh of [...refreshers]) {
        try { refresh() } catch { /* 单条 feed 失败不影响其他 */ }
      }
    }
    if (typeof ctx.on === 'function') {
      const off = ctx.on('credentials/reference-updated', (ref) => {
        if (CREDENTIAL_REFS.has(String(ref))) refreshAfterCredentialChange()
      })
      if (typeof off === 'function' && typeof dshCtx.effect === 'function') {
        dshCtx.effect(() => off, 'dsh-go-bailian-plan: credentials')
      }
    }

    const followTurns = (scope, refresh) => {
      const scopeSession = scope?.sessionId
      const listener = (sessionId) => {
        if (sessionId === undefined || !scopeSession || sessionId === scopeSession) refresh()
      }
      turnListeners.add(listener)
      return () => turnListeners.delete(listener)
    }

    // 所有 feed 共用一条 5 分钟定时器；并发刷新会共享一次 inflight。
    const timer = setInterval(() => {
      for (const refresh of [...refreshers]) {
        try { refresh() } catch { /* 单条 feed 失败不影响其他 */ }
      }
    }, AUTO_REFRESH_MS)
    timer.unref?.()
    if (typeof dshCtx.effect === 'function') {
      dshCtx.effect(() => () => {
        disposed = true
        clearInterval(timer)
        abort.abort()
      }, 'dsh-go-bailian-plan: timers')
    }

    const createFeed = ({ scope, emit, initialForce, paint, paintLoading, paintError, extra, loadingData }) => {
      let stopped = false
      let running = false
      let again = false
      const withExtra = async (base) => {
        if (typeof extra !== 'function') return base
        try {
          return { ...base, ...(await extra()) }
        } catch {
          return base
        }
      }

      const run = (force) => {
        if (stopped || disposed) return
        if (running) {
          if (force) again = true
          return
        }
        running = true
        ;(async () => {
          try {
            const result = await load(force)
            // 回合结束会让 epoch 递增；旧 epoch 的结果直接丢弃，等 again 再取新值。
            if (result.epoch !== epoch) {
              if (!stopped && !disposed) again = true
              return
            }
            const data = await withExtra(paint(result.info, false))
            if (result.epoch !== epoch) {
              if (!stopped && !disposed) again = true
              return
            }
            if (!stopped && !disposed) emit(data)
          } catch (error) {
            const base = cache ? paint(cache.info, true) : paintError(error)
            const data = await withExtra(base)
            if (!stopped && !disposed) emit(data)
          }
        })()
          .catch(() => { /* 包含 emit 抛错，避免未处理的 Promise 拒绝 */ })
          .finally(() => {
            running = false
            if (again && !stopped && !disposed) {
              again = false
              run(true)
            }
          })
      }

      const refresh = () => run(true)
      refreshers.add(refresh)
      const detach = followTurns(scope, refresh)
      emit(loadingData ?? paintLoading())
      run(initialForce)
      return () => {
        stopped = true
        refreshers.delete(refresh)
        detach()
      }
    }

    dshCtx.dshGo.strip(STRIP_ID, (scope, emit, caps) => {
      const zh = isChinese(caps.locale)
      return createFeed({
        scope,
        emit,
        initialForce: true,
        paint: (info, stale) => stripSuccess(info, zh, { stale }),
        paintLoading: () => stripLoading(zh),
        paintError: (error) => stripError(zh, error?.code),
      })
    })

    dshCtx.dshGo.panel(PANEL_ID, {
      view: (scope, caps) => {
        const zh = isChinese(caps?.locale)
        const credentials = dshCtx.get?.('credentials')
        const canStore = Boolean(credentials
          && typeof credentials.set === 'function'
          && typeof credentials.unset === 'function')
        const components = Array.isArray(caps?.components) ? caps.components : []
        const canInput = components.includes('form') && components.includes('textField')
        return buildPanelView(zh, { canInput, canStore })
      },
      data: async (scope, emit, caps) => {
        const zh = isChinese(caps?.locale)
        // 先把 AccessKey 状态和空表单发出去，再开始查询用量；这样用量超时
        // 或失败时，设置区仍然可以立即使用。
        const initialAccessKey = await buildAccessKeyData(dshCtx, zh)
        return createFeed({
          scope,
          emit,
          initialForce: false,
          loadingData: { ...panelPlaceholder(), ...initialAccessKey },
          paint: (info) => panelData(info),
          paintError: () => panelPlaceholder(),
          extra: () => buildAccessKeyData(dshCtx, zh),
        })
      },
      actions: {
        save: (scope, event) => {
          const zh = isChinese(event?.locale)
          const values = event?.value?.values
          const rawId = values !== null && typeof values === 'object' ? values['data.form.accessKeyId'] : undefined
          const rawSecret = values !== null && typeof values === 'object' ? values['data.form.accessKeySecret'] : undefined
          const id = typeof rawId === 'string' ? rawId.trim() : ''
          const secret = typeof rawSecret === 'string' ? rawSecret.trim() : ''
          if (id === '' || secret === '') {
            return { toast: zh ? '请填写 AccessKey ID 和 Secret' : 'Enter both AccessKey ID and Secret' }
          }
          if (id.length < 6 || secret.length < 6 || id.length > 256 || secret.length > 256
            || /\s/.test(id) || /\s/.test(secret)) {
            return { toast: zh ? 'AccessKey 格式不正确，未保存' : 'That AccessKey format is not valid; nothing saved' }
          }
          const credentials = dshCtx.get?.('credentials')
          if (!credentials || typeof credentials.set !== 'function') {
            return { toast: zh ? '当前主机没有可写的凭据存储' : 'This host has no writable credential store' }
          }
          return {
            pending: {
              label: zh ? '正在验证 AccessKey' : 'Verifying AccessKey',
              timeoutMs: 25000,
            },
            result: async (signal) => {
              try {
                await validateAccessKeyPair(id, secret, signal)
              } catch (error) {
                if (signal?.aborted === true) return undefined
                return { toast: credentialErrorText(zh, error?.code) }
              }
              try {
                await credentials.set(ACCESS_KEY_ID_REF, id)
                await credentials.set(ACCESS_KEY_SECRET_REF, secret)
              } catch {
                return { toast: zh ? '保存 AccessKey 失败，请重试' : 'Could not save the AccessKey; try again' }
              }
              let tokenWarning = false
              if (typeof credentials.unset === 'function') {
                try {
                  await credentials.unset(SECURITY_TOKEN_REF)
                } catch {
                  tokenWarning = true
                }
              }
              const data = await buildAccessKeyData(dshCtx, zh)
              return [
                {
                  toast: tokenWarning
                    ? (zh ? 'AccessKey 已保存，但旧 Security Token 未能清除' : 'AccessKey saved, but the old Security Token could not be cleared')
                    : (zh ? 'AccessKey 已保存，状态条将刷新' : 'AccessKey saved; the strip will refresh'),
                },
                { type: 'patch', id: PANEL_ID, data },
              ]
            },
          }
        },
        clear: async (scope, event) => {
          const zh = isChinese(event?.locale)
          const credentials = dshCtx.get?.('credentials')
          if (!credentials || typeof credentials.unset !== 'function') {
            return { toast: zh ? '当前主机没有可写的凭据存储' : 'This host has no writable credential store' }
          }
          try {
            await credentials.unset(ACCESS_KEY_ID_REF)
            await credentials.unset(ACCESS_KEY_SECRET_REF)
            await credentials.unset(SECURITY_TOKEN_REF)
          } catch {
            return { toast: zh ? '清除 AccessKey 失败，请重试' : 'Could not clear the AccessKey; try again' }
          }
          const data = await buildAccessKeyData(dshCtx, zh)
          return [
            {
              toast: data.configured
                ? (zh ? '凭据库已清除，但环境变量仍提供 AccessKey' : 'Credential store cleared, but environment variables still provide an AccessKey')
                : (zh ? '已清除保存的 AccessKey' : 'Saved AccessKey cleared'),
            },
            { type: 'patch', id: PANEL_ID, data },
          ]
        },
      },
    })
  })
}
