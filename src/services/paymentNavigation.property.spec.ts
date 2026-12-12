/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import { it, expect, vi } from 'vitest'
import { preparePaymentNavigation } from './paymentNavigation'

it('属性｜开窗受限、标签关闭、重复处理、异常和取消时，同一操作至多导航一次，不留可回收空白页', () => {
  for (const state of ['ok', 'blocked', 'throws', 'closed', 'unwritable', 'moved', 'skip']) {
    for (const cancelled of [true, false]) for (const raw of ['/pay', 'https://test.invalid/pay?q=1', 'weixin://test', 'alipays://test', ' ', 'data:,test']) {
      const close = vi.fn()
      const click = vi.fn(() => { if (state === 'unwritable') throw Error('不可写') })
      const assign = vi.fn()
      const popup = { closed: false, close, opener: {} as unknown, document: {
        createElement: () => ({ click }), title: '', body: { textContent: '' }
      }, location: { href: 'about:blank' } }
      const open = vi.fn(() => {
        if (state === 'throws') throw Error('被禁止')
        return state === 'blocked' ? null : popup
      })
      const host = { open, location: { assign, href: 'https://test.invalid/center' } } as unknown as Window
      const nav = preparePaymentNavigation(state !== 'skip', host)
      if (state === 'moved') popup.location.href = 'https://test.invalid/another'
      if (state === 'closed') popup.closed = true
      if (cancelled) nav.dispose()
      const valid = !cancelled && raw !== ' ' && raw !== 'data:,test'
      expect(nav.navigate(raw)).toBe(valid ? state === 'ok' ? 'popup' : 'current' : null)
      expect(nav.navigate('/second')).toBeNull()
      nav.dispose()
      nav.dispose()
      expect(open).toHaveBeenCalledTimes(state === 'skip' ? 0 : 1)
      expect(assign).toHaveBeenCalledTimes(Number(valid && state !== 'ok'))
      expect(click).toHaveBeenCalledTimes(Number(valid && ['ok', 'unwritable'].includes(state)))
      expect(close).toHaveBeenCalledTimes(Number(state === 'unwritable' || (state === 'ok' && !valid)))
      if (state === 'ok') expect(popup.opener).toBeNull()
    }
  }
})
