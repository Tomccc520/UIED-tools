/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import { expect, it, vi } from 'vitest'
import { fontOptions, renderAscii } from './fonts'

it('属性｜每款内置字体在断网时均可生成，逆序切换再生成仍得到原文对应的结果', async () => {
  const fetch = vi.fn().mockRejectedValue(Error('离线'))
  vi.stubGlobal('fetch', fetch)
  try {
    expect(new Set(fontOptions).size).toBe(21)
    const expected = new Map()
    for (const font of fontOptions) {
      const art = await renderAscii('UIED 307', font)
      expect(art.trim().length, font).toBeGreaterThan(0)
      expect(art).not.toBe(await renderAscii('B', font))
      expected.set(font, art)
    }
    for (const font of [...fontOptions].reverse()) {
      expect(await renderAscii('UIED 307', font)).toBe(expected.get(font))
    }
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    vi.unstubAllGlobals()
  }
})
