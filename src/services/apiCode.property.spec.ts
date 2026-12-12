/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import { afterEach, expect, it, vi } from 'vitest'
import { fetchCopywritingText, fetchCopywritingTranslation } from './copywriting'
import { getHomepageLearningFeed } from './homepageLearning'
import { getFrontendUserToken, getFrontendUserProfile, loginFrontendUser, purchaseFrontendUserProduct } from './frontendUser'

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

it.each(['member_plan', 'points_pack'] as const)('属性｜%s 无渠道时不发订单，真实渠道的待支付订单不触发模拟回调', async productType => {
  const writes: Array<{ path: string, body: unknown }> = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, options: RequestInit) => {
    const path = new URL(url, window.location.origin).pathname
    if (options.method === 'POST') writes.push({ path, body: JSON.parse(String(options.body)) })
    const data = path.endsWith('/profile') ? { uid: '307' } : { order: { orderSn: 'fixture', status: 0, productType } }
    return new Response(JSON.stringify({ code: 200, data }))
  }))
  localStorage.setItem('uiedtool.frontend.user.token', 'offline-fixture')
  for (const empty of ['', ' ', '\t\n', '\u3000', '\u00a0']) {
    await expect(purchaseFrontendUserProduct(productType, ' entry ', empty)).rejects.toThrow('当前没有可用支付渠道')
  }
  expect(fetch).not.toHaveBeenCalled()
  for (const channel of ['WxPay', 'ALIPAY', 'custom']) {
    writes.length = 0
    const order = await purchaseFrontendUserProduct(productType, ' entry ', '  ' + channel + '\t')
    expect(order?.order).toMatchObject({ orderSn: 'fixture', status: 0 })
    expect(writes).toEqual([{
      path: '/api/common/frontend-user/purchase',
      body: { productType, productCode: 'entry', payChannel: channel.toLowerCase() }
    }])
  }
})

it('属性｜十类文案和翻译只有在 HTTP 成功且业务码有效时才采用正文，直返结果也保留来源', async () => {
  const kinds = ['yiyan', 'kfc', 'poison-soup', 'daily-poem', 'funny', 'inspiring', 'moments', 'comfort', 'dog-diary', 'cloud-music'] as const
  const data = { text: '  一言 & 译文 🌿  ', source: 'fallback' }
  let payload: unknown
  let status = 200
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(payload), { status })))
  for (status of [200, 502]) for (const code of [200, '200', undefined, 0, 500, '200.0', [200], null]) {
    payload = code === undefined ? data : { code, data, msg: '业务提示' }
    const valid = status === 200 && (code === 200 || code === '200' || code === undefined)
    for (const kind of kinds) {
      const value = fetchCopywritingText(kind)
      if (valid) await expect(value).resolves.toEqual({ ...data, text: data.text.trim() })
      else await expect(value).rejects.toThrow()
    }
    const translated = fetchCopywritingTranslation(data.text)
    if (valid) await expect(translated).resolves.toBe(data.text.trim())
    else await expect(translated).rejects.toThrow()
  }
})

it.each(['登录', '学习'])('属性｜%s 只接受数字 200 或字符串 200，错误不能写入登录态', async entry => {
  const data = { token: 'fixture', profile: { uid: 'user-id' }, items: [] }
  let code: unknown
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code, data, msg: '业务错误' }))))
  for (code of [null, undefined, false, '200.0', [200], [['200']], '0200', ' 200', '2e2', '+200', {}, 401, '403', -1, 200, '200']) {
    localStorage.clear()
    const request = entry === '登录' ? loginFrontendUser('example', 'fixture') : getHomepageLearningFeed()
    const ok = code === 200 || code === '200'
    if (ok) await expect(request).resolves.toBeDefined()
    else if (code === 401 || code === '403') await expect(request).rejects.toMatchObject({ code: Number(code) })
    else await expect(request).rejects.toThrow('业务错误')
    expect(getFrontendUserToken()).toBe(ok && entry === '登录' ? 'fixture' : '')
    expect(getFrontendUserProfile()?.uid).toBe(ok && entry === '登录' ? 'user-id' : undefined)
  }
})
