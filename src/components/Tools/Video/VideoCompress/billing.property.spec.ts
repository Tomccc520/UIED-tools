// @vitest-environment node
/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import { describe, expect, it, vi } from 'vitest'
import { useVideoCompressionBilling } from './useVideoCompressionBilling'

const boundary = vi.hoisted(() => ({
  uid: 1, ticket: 0, charge: vi.fn(), settle: vi.fn()
}))
vi.mock('@/composables/useToolConsume', () => ({ useToolConsume: () => ({ ensureToolConsume: boundary.charge }) }))
vi.mock('@/composables/useCoreToolManualConsume', () => ({
  createCoreToolRunRequestId: () => String(++boundary.ticket),
  useCoreToolManualConsume: () => ({ resolveCoreToolRun: boundary.settle })
}))
vi.mock('@/services/frontendUser', () => ({ getFrontendUserProfile: () => ({ uid: boundary.uid }) }))

const files = [new File(['x'], '同名.mp4'), new File(['y'], '同名.mp4')]
type Outcome = 'success' | 'failed'
type Receipt = 'reserved' | 'committed' | 'free'
type Charge = { requestId: string; toolKey: string; onConsumed: (receipt: unknown) => void }

/** 等到本轮授权与结算产生的微任务清空，不假定实际执行了几次 Promise.then。 */
const drain = () => new Promise<void>(done => setImmediate(done))

/** 只替换计费网络边界，采集真实任务发出的请求、终态和账户。 */
function recording(status: Receipt) {
  boundary.ticket = 0
  boundary.uid = 1
  const events: string[] = []
  boundary.charge.mockReset().mockImplementation(async ({ requestId, toolKey, onConsumed }: Charge) => {
    events.push(['open', requestId, toolKey, boundary.uid].join('/'))
    if (status !== 'free') onConsumed({ status, profile: { uid: boundary.uid } })
    return true
  })
  boundary.settle.mockReset().mockImplementation(async (id: string, outcome: Outcome, _: string, uid: string) => {
    events.push([outcome, id, uid].join('/'))
  })
  return events
}

describe('视频跨引擎重试和积分结算状态机', () => {
  it('枚举四步内更换文件、账号或策略、重试、结束的组合，逐步核对账本和可重试状态', async () => {
    // A/B 同名但不同文件；C/D 分别与 A 只差策略、账号。
    const actions = ['A', 'B', 'C', 'D', 'retry', 'success', 'failed'] as const
    for (const receipt of ['reserved', 'free', 'committed'] as const) {
      for (let n = 0; n < actions.length ** 4; n++) {
        const actual = recording(receipt)
        const billing = useVideoCompressionBilling()
        const expected: string[] = []
        const trace = []
        let active = ''
        let id = 0
        let retry = false
        /** 独立账本模型按代号判断是否新开任务，只有真实预扣有结算。 */
        function close(outcome: Outcome) {
          if (active && receipt === 'reserved') expected.push([outcome, id, active === 'D' ? 2 : 1].join('/'))
          active = ''
          retry = false
        }
        for (let step = 0; step < 4; step++) {
          const action = actions[Math.floor(n / actions.length ** step) % actions.length]
          trace.push(action)
          if (action === 'success' || action === 'failed') {
            billing.finish(action)
            close(action)
          } else if (action === 'retry') {
            billing.retainForRetry()
            retry = !!active
          } else {
            const key = action === 'C' ? 'alternate' : 'compress'
            boundary.uid = action === 'D' ? 2 : 1
            if (active !== action) {
              close('failed')
              expected.push(['open', ++id, key, boundary.uid].join('/'))
              active = action
            }
            retry = false
            if (!await billing.authorize(files[Number(action === 'B')], key)) throw Error(trace.join(' '))
          }
          await drain()
          if (billing.canResumeTask.value !== retry || expected.join() !== actual.join()) {
            throw Error(JSON.stringify({ receipt, trace, expected, actual, retry }))
          }
        }
      }
    }
  }, 20000)

  it('迟到授权在取消后不能放行，重复终态只处理第一次，旧账号退款先于下一个预扣', async () => {
    for (const receipt of ['reserved', 'free', 'committed'] as const) for (const end of ['failed', 'success'] as const) {
      const events = recording(receipt)
      const billing = useVideoCompressionBilling()
      let complete!: () => void
      boundary.charge.mockImplementationOnce(({ onConsumed }: Charge) => new Promise<boolean>(resolve => {
        complete = () => {
          if (receipt !== 'free') onConsumed({ status: receipt, profile: { uid: 1 } })
          resolve(true)
        }
      }))
      const first = billing.authorize(files[0], 'compress')
      await drain()
      expect(billing.authorize(files[0], 'compress')).toBe(first)
      billing.finish(end)
      billing.finish(end === 'failed' ? 'success' : 'failed')
      boundary.uid = 2
      const next = billing.authorize(files[1], 'compress')
      await drain()
      expect(boundary.charge).toHaveBeenCalledTimes(1)
      complete()
      expect(await first).toBe(false)
      expect(await next).toBe(true)
      expect(events).toEqual(receipt === 'reserved' ? [end + '/1/1', 'open/2/compress/2'] : ['open/2/compress/2'])
    }
  })
})
