import { fetchBailianUsage } from './bailian.js'
import {
  buildPanelView,
  panelData,
  panelPlaceholder,
  stripError,
  stripLoading,
  stripSuccess,
} from './view.js'

export const name = 'dsh-go-bailian-plan'

const STRIP_ID = 'planStrip'
const PANEL_ID = 'planPanel'
const AUTO_REFRESH_MS = 5 * 60 * 1000
const CACHE_TTL_MS = 60 * 1000

const isChinese = (locale) => !String(locale ?? '').toLowerCase().startsWith('en')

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

    const followTurns = (scope, refresh) => {
      const listener = (sessionId) => {
        if (sessionId === undefined || !scope.sessionId || sessionId === scope.sessionId) refresh()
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

    const createFeed = ({ scope, emit, initialForce, paint, paintLoading, paintError }) => {
      let stopped = false
      let running = false
      let again = false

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
            if (!stopped && !disposed) emit(paint(result.info, false))
          } catch (error) {
            if (!stopped && !disposed) emit(cache ? paint(cache.info, true) : paintError(error))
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
      emit(paintLoading())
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
      view: (scope, caps) => buildPanelView(isChinese(caps.locale)),
      data: (scope, emit, caps) => createFeed({
        scope,
        emit,
        initialForce: false,
        paint: (info) => panelData(info),
        paintLoading: () => panelPlaceholder(),
        paintError: () => panelPlaceholder(),
      }),
    })
  })
}
