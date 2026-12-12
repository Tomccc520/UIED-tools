/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import { it, expect } from 'vitest'
import { parseWallpaperResponse } from './wallpaper'

it('属性｜多种壁纸响应只兼容明确的成功码和安全素材地址，不能把数组或科学记数法当成成功码', () => {
  const url = 'https://example.org/a.jpg'
  const codes = [200, '200', undefined, [200], '0xc8', '2e2', {}, 500, false, null]
  const addresses = [url, 'http://www.wudada.online/a.png', 'http://example.org/a.png',
    'https://u@example.org/a', 'https://u:p@example.org/a', '//example.org/a.jpg', 'data:,x', '', null, [url]]
  for (const key of ['imgurl', 'url', 'data']) for (const code of codes) for (const [i, address] of addresses.entries()) {
    const payload = { code, [key]: address }
    if ((code === 200 || code === '200' || code === undefined) && i <= 1) {
      expect(parseWallpaperResponse(payload)).toBe(i === 0 ? url : 'https://www.wudada.online/a.png')
    } else {
      expect(() => parseWallpaperResponse(payload), JSON.stringify(payload)).toThrow()
    }
  }
  expect(parseWallpaperResponse(url)).toBe(url)
})
