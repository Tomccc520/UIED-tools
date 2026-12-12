/**
 * @file useToolConsume.spec.ts
 * @description 工具登录与积分门禁单元测试，覆盖前台登录总开关的免登录放行行为。
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-07-17
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { h, reactive } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { TOOL_CONSUME_MANUAL_ROUTE_PATHS, TOOL_CONSUME_GUARD_FALSE_POSITIVE_WHITELIST } from '@/config/toolConsumeGuard'
import { useGlobalToolConsumeGuard } from './useGlobalToolConsumeGuard'

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  consumeFrontendUserPoints: vi.fn(),
  dispatchFrontendUserLoginPrompt: vi.fn(),
  getRequiredSitePublicConfig: vi.fn(),
  isFrontendUserLoggedIn: vi.fn(),
  trackToolRankingEvent: vi.fn(),
  error: vi.fn(),
  warning: vi.fn()
}))

vi.mock('element-plus', () => ({
  ElMessage: {
    error: mocks.error,
    success: vi.fn(),
    warning: mocks.warning
  }
}))

const route = reactive({ path: '/tools/ai/ocr', fullPath: '/tools/ai/ocr' })
vi.mock('vue-router', () => ({
  useRoute: () => route,
  useRouter: () => ({ push: mocks.navigate })
}))

vi.mock('@/services/frontendUser', () => ({
  consumeFrontendUserPoints: mocks.consumeFrontendUserPoints,
  dispatchFrontendUserLoginPrompt: mocks.dispatchFrontendUserLoginPrompt,
  getFrontendUserProfile: vi.fn(() => null),
  isFrontendUserLoggedIn: mocks.isFrontendUserLoggedIn
}))

vi.mock('@/services/siteConfig', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/services/siteConfig')>(),
  getRequiredSitePublicConfig: mocks.getRequiredSitePublicConfig,
  getSitePublicConfig: async () => ({ toolCategories: [] })
}))

vi.mock('@/services/toolRanking', () => ({
  trackToolRankingEvent: mocks.trackToolRankingEvent
}))

import { useToolConsume } from './useToolConsume'
import { isInternalToolRuntimeLink, useToolRuntimeGate } from './useToolRuntimeGate'

const createSiteConfig = (loginEnabled: boolean) => ({
  loginEnabled,
  loginToolConsumeRules: [],
  toolCategories: []
})

describe('useToolConsume', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((mock) => mock.mockReset())
    mocks.isFrontendUserLoggedIn.mockReturnValue(false)
    mocks.trackToolRankingEvent.mockResolvedValue(undefined)
  })

  it('前台登录关闭时应跳过登录弹窗和积分扣减并直接放行', async () => {
    mocks.getRequiredSitePublicConfig.mockResolvedValue(createSiteConfig(false))
    const { ensureToolConsume } = useToolConsume()

    const onConsumed = vi.fn()
    await expect(ensureToolConsume({ toolKey: 'ai-ocr', action: 'run', onConsumed })).resolves.toBe(true)
    expect(onConsumed).not.toHaveBeenCalled()
    expect(mocks.dispatchFrontendUserLoginPrompt).not.toHaveBeenCalled()
    expect(mocks.consumeFrontendUserPoints).not.toHaveBeenCalled()
  })

  it('只有消费 API 的真实回执通知调用方，并透传幂等 requestId', async () => {
    mocks.getRequiredSitePublicConfig.mockResolvedValue(createSiteConfig(true))
    mocks.isFrontendUserLoggedIn.mockReturnValue(true)
    const receipt = { requestId: 'video_task_0001', status: 'reserved', consumePoints: 5,
      remainPoints: 0, profile: { uid: '1001' }, dailyGiftApplied: false }
    mocks.consumeFrontendUserPoints.mockResolvedValue(receipt)
    const onConsumed = vi.fn()
    const { ensureToolConsume } = useToolConsume()
    await expect(ensureToolConsume({ toolKey: 'video-compress-large', action: 'compress', requestId: receipt.requestId, onConsumed })).resolves.toBe(true)
    expect(mocks.consumeFrontendUserPoints).toHaveBeenCalledWith('video-compress-large', 'compress', receipt.requestId)
    expect(onConsumed).toHaveBeenCalledExactlyOnceWith(receipt)
  })

  it('免费策略和下载登录校验不创建可退款的消费回执', async () => {
    mocks.getRequiredSitePublicConfig.mockResolvedValue({ ...createSiteConfig(true), loginToolConsumeRules: [
      { toolKey: 'video-compress', needLogin: false, consumePoints: 0, memberFree: true, status: 1 }
    ] })
    mocks.isFrontendUserLoggedIn.mockReturnValue(true)
    const onConsumed = vi.fn()
    const { ensureToolConsume } = useToolConsume()
    await expect(ensureToolConsume({ toolKey: 'video-compress', action: 'compress', onConsumed })).resolves.toBe(true)
    await expect(ensureToolConsume({ toolKey: 'video-compress-large', mode: 'check-login', onConsumed })).resolves.toBe(true)
    expect(mocks.consumeFrontendUserPoints).not.toHaveBeenCalled()
    expect(onConsumed).not.toHaveBeenCalled()
  })

  it('前台登录开启且用户未登录时应继续拉起登录提示', async () => {
    mocks.getRequiredSitePublicConfig.mockResolvedValue(createSiteConfig(true))
    const { ensureToolConsume } = useToolConsume()

    await expect(ensureToolConsume({ toolKey: 'ai-ocr', action: 'run' })).resolves.toBe(false)
    expect(mocks.dispatchFrontendUserLoginPrompt).toHaveBeenCalledOnce()
    expect(mocks.consumeFrontendUserPoints).not.toHaveBeenCalled()
  })

  it('站点配置读取失败时应保守拦截，避免误进入免登录模式', async () => {
    mocks.getRequiredSitePublicConfig.mockRejectedValue(new Error('network error'))
    const { ensureToolConsume } = useToolConsume()

    await expect(ensureToolConsume({ toolKey: 'ai-ocr', action: 'run' })).resolves.toBe(false)
    expect(mocks.error).toHaveBeenCalledWith('站点配置服务暂时不可用，请稍后重试')
    expect(mocks.dispatchFrontendUserLoginPrompt).not.toHaveBeenCalled()
    expect(mocks.consumeFrontendUserPoints).not.toHaveBeenCalled()
  })
})

it('属性｜配置异常、停用、免登录、登录校验和实际扣分的笛卡尔积都遵守放行顺序', async () => {
  const { ensureToolConsume } = useToolConsume()
  const receipt = { status: 'reserved', requestId: 'ticket-1', dailyGiftApplied: false }
  const flags = [false, true]
  for (const login of ['error', true, false] as const) for (const enabled of flags) {
    for (const loggedIn of flags) for (const free of flags) for (const paid of flags) {
      for (const mode of ['check-login', 'consume'] as const) for (const expired of flags) {
        const detail = JSON.stringify({ login, enabled, loggedIn, free, paid, mode, expired })
        for (const mock of Object.values(mocks)) mock.mockReset()
        mocks.trackToolRankingEvent.mockResolvedValue(undefined)
        mocks.isFrontendUserLoggedIn.mockReturnValue(loggedIn)
        if (login === 'error') mocks.getRequiredSitePublicConfig.mockRejectedValue(Error('离线'))
        else mocks.getRequiredSitePublicConfig.mockResolvedValue({
          ...createSiteConfig(login),
          loginToolConsumeRules: [{ toolKey: ' T ', needLogin: !free, consumePoints: paid ? 2 : 0, status: Number(enabled) }]
        })
        const onConsumed = vi.fn()
        mocks.consumeFrontendUserPoints.mockResolvedValue(expired ? null : receipt)
        const allowed = await ensureToolConsume({ toolKey: 't', requestId: receipt.requestId, mode, onConsumed })
        const open = login !== 'error' && enabled
        const gate = login === true && (!free || paid)
        const needsReceipt = open && gate && loggedIn && mode === 'consume'
        expect(allowed, detail).toBe(open && (!gate || loggedIn) && (!needsReceipt || !expired))
        expect(mocks.getRequiredSitePublicConfig, detail).toHaveBeenCalledTimes(1)
        expect(mocks.consumeFrontendUserPoints, detail).toHaveBeenCalledTimes(Number(needsReceipt))
        expect(onConsumed, detail).toHaveBeenCalledTimes(Number(needsReceipt && !expired))
      }
    }
  }
})

it('属性｜榜单入口按站内外和停用状态决定去向，访问入口不产生积分消费', async () => {
  const { openToolEntry } = useToolRuntimeGate()
  const popup = vi.spyOn(window, 'open').mockReturnValue(null)
  const entries = [
    ['/tools/ai/work-summary?type=annual', 'ai-work-summary-annual'],
    ['/tools/unit?active=length', 'unit-active-length'],
    ['/tools/video/convert', 'video-format-convert'],
    ['https://example.invalid/tools/json', 'external'],
    ['//example.invalid/tools/ai', 'external'],
    ['javascript:void(0)', 'rejected'],
    ['data:text/plain,fixture', 'rejected']
  ] as const
  try {
    for (const [url, key] of entries) for (const status of [0, 1]) for (const loginEnabled of [false, true]) {
      for (const loggedIn of [false, true]) for (const available of [false, true]) {
        vi.clearAllMocks()
        mocks.isFrontendUserLoggedIn.mockReturnValue(loggedIn)
        mocks.getRequiredSitePublicConfig.mockResolvedValue({
          ...createSiteConfig(loginEnabled),
          loginToolConsumeRules: [{ toolKey: key, status: Number(available), needLogin: true, consumePoints: 3 }]
        })
        const internal = isInternalToolRuntimeLink(url)
        const allowed = status === 1 && key !== 'rejected' && (key === 'external' || (available && (!loginEnabled || loggedIn)))
        const result = await openToolEntry(
          { url: ' ' + url + ' ', isExternal: !internal, status },
          { consumeMode: internal ? 'check-login' : 'none', action: 'open', source: 'ai-ranking' }
        )
        expect(result, JSON.stringify({ url, status, loginEnabled, loggedIn, available })).toBe(allowed)
        expect(mocks.navigate.mock.calls).toEqual(allowed && key !== 'external' ? [[url]] : [])
        expect(popup.mock.calls).toEqual(allowed && key === 'external' ? [[url, '_blank', 'noopener,noreferrer']] : [])
        expect(mocks.consumeFrontendUserPoints).not.toHaveBeenCalled()
      }
    }
  } finally { popup.mockRestore() }
})

/** 在文档中挂载真实捕获监听器，按钮、文本和图标共享同一业务回调。 */
function guardFixture() {
  for (const mock of Object.values(mocks)) mock.mockReset()
  mocks.isFrontendUserLoggedIn.mockReturnValue(true)
  mocks.trackToolRankingEvent.mockResolvedValue(undefined)
  mocks.consumeFrontendUserPoints.mockResolvedValue({ dailyGiftApplied: false, consumePoints: 1, remainPoints: 2 })
  mocks.getRequiredSitePublicConfig.mockResolvedValue(createSiteConfig(true))
  route.path = '/tools/json'
  route.fullPath = route.path + '?mode=plain#edit'
  const run = vi.fn()
  const wrapper = mount({
    /** 注册捕获器，模拟真实工具页含文字和 SVG 的操作按钮。 */
    setup() {
      useGlobalToolConsumeGuard()
      return () => h('button', { onClick: run }, [h('span', '下载结果'), h('svg', [h('path')])])
    }
  }, { attachTo: document.body })
  const button = wrapper.element as HTMLButtonElement
  return { button, run, wrapper }
}

it.each(['button', 'span', 'path'])('属性｜%s 连续点击在授权前不执行业务，获得回执只执行一次，拒绝不执行', async selector => {
  const { button, run, wrapper } = guardFixture()
  try {
    const target = selector === 'button' ? button : button.querySelector(selector)!
    for (const count of [2, 1, 5]) for (const accept of [true, false]) {
      vi.clearAllMocks()
      let finish!: (value: ReturnType<typeof createSiteConfig>) => void
      mocks.getRequiredSitePublicConfig.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
      for (let i = 0; i < count; i++) target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
      await flushPromises()
      expect(run).not.toHaveBeenCalled()
      expect(mocks.getRequiredSitePublicConfig).toHaveBeenCalledTimes(1)
      mocks.isFrontendUserLoggedIn.mockReturnValue(accept)
      finish(createSiteConfig(true))
      await flushPromises()
      expect(mocks.consumeFrontendUserPoints).toHaveBeenCalledTimes(Number(accept))
      expect(run).toHaveBeenCalledTimes(Number(accept))
      expect(mocks.dispatchFrontendUserLoginPrompt).toHaveBeenCalledTimes(Number(!accept))
    }
  } finally { wrapper.unmount() }
})

it('属性｜配置或回执晚于页面更新时不得触发过期操作，提交消费前失效只允许零请求', async () => {
  for (const stage of ['配置', '回执']) for (const change of ['路由', '往返', '卸载', '按钮禁用', '动作改变']) {
    const { button, run, wrapper } = guardFixture()
    try {
      let finish!: (result: unknown) => void
      const api = stage === '配置' ? mocks.getRequiredSitePublicConfig : mocks.consumeFrontendUserPoints
      api.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
      button.click()
      await flushPromises()
      expect(api).toHaveBeenCalledOnce()
      if (change === '路由' || change === '往返') {
        const previous = route.fullPath
        route.fullPath = '/tools/json?mode=other'
        if (change === '往返') route.fullPath = previous
      }
      if (change === '卸载') wrapper.unmount()
      if (change === '按钮禁用') button.disabled = true
      if (change === '动作改变') button.textContent = '开始处理'
      finish(stage === '配置' ? createSiteConfig(true) : { dailyGiftApplied: false })
      await flushPromises()
      expect(mocks.consumeFrontendUserPoints, stage + change).toHaveBeenCalledTimes(Number(stage === '回执'))
      expect(run, stage + change).not.toHaveBeenCalled()
    } finally { if (button.isConnected) wrapper.unmount() }
  }
})

it('属性｜每条手动登记路由只进入页面自己的校验，普通操作和白名单不会额外扣分', async () => {
  const { button, run, wrapper } = guardFixture()
  try {
    for (const path of TOOL_CONSUME_MANUAL_ROUTE_PATHS) for (const suffix of ['', '/']) {
      route.path = path + suffix
      route.fullPath = route.path + '?step=1#top'
      button.click()
    }
    route.path = route.fullPath = '/tools/json'
    for (const title of TOOL_CONSUME_GUARD_FALSE_POSITIVE_WHITELIST) {
      button.textContent = title
      button.click()
    }
    button.textContent = '取消下载'
    button.click()
    await flushPromises()
    expect(run).toHaveBeenCalledTimes(TOOL_CONSUME_MANUAL_ROUTE_PATHS.length * 2 + TOOL_CONSUME_GUARD_FALSE_POSITIVE_WHITELIST.length + 1)
    expect(mocks.getRequiredSitePublicConfig).not.toHaveBeenCalled()
    expect(mocks.consumeFrontendUserPoints).not.toHaveBeenCalled()
  } finally { wrapper.unmount() }
})
