// @vitest-environment jsdom
/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getDefaultSitePublicConfig, normalizeChangelogTimeline, getSitePublicConfig, getRequiredSitePublicConfig, normalizeToolSeoTitle } from './siteConfig'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('公共配置与 SEO 属性', () => {
  it('清理任意次数重复的固定短语后保持幂等，保留其他运营文案', () => {
    for (const word of ['在线工具', '工具大全']) for (let n = 1; n <= 50; n++) {
      const value = normalizeToolSeoTitle('标题｜' + word.repeat(n) + '，免费')
      expect(normalizeToolSeoTitle(value)).toBe(value)
      expect(value).toBe('标题｜' + word + '，免费')
    }
  })

  it('不同接口的缓存和并发请求互不串用，同一接口只发起一次请求', async () => {
    const fetch = vi.fn(async (url: string) => ({
      ok: true, json: async () => ({ code: 200, data: { loginEnabled: url.startsWith('/on?') } })
    }))
    vi.stubGlobal('fetch', fetch)
    for (const flags of [[true, false, true], [false, true, false], [true, true, true]]) {
      fetch.mockClear()
      const configs = await Promise.all(flags.map(flag =>
        getSitePublicConfig({ endpoint: flag ? '/on' : '/off', forceRefresh: true })))
      expect(configs.map(item => item.loginEnabled)).toEqual(flags)
      expect(fetch).toHaveBeenCalledTimes(new Set(flags).size)
      for (const flag of flags) {
        expect((await getSitePublicConfig({ endpoint: flag ? '/on' : '/off' })).loginEnabled).toBe(flag)
      }
      expect(fetch).toHaveBeenCalledTimes(new Set(flags).size)
    }
  })

  it('严格配置只接受有效成功码和已识别开关，非法值不能被隐式转换为免费模式', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    for (const code of [200, '200', [200], '0xc8', '2e2', 0, false, undefined]) {
      for (const flag of [true, 1, 'TRUE', ' 1 ', false, 0, 'false', '0', '', 'no', 2, null, {}]) {
        vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ code, data: { loginEnabled: flag } }) }))
        const result = getRequiredSitePublicConfig()
        const on = [true, 1, 'TRUE', ' 1 '].includes(flag as string)
        if ((code === 200 || code === '200') && (on || [false, 0, 'false', '0'].includes(flag as string))) {
          await expect(result).resolves.toMatchObject({ loginEnabled: on })
        } else {
          await expect(result).rejects.toHaveProperty('kind')
        }
      }
    }
  })
})

it('属性｜两份默认配置不能共享任何可变子对象，更新记录反复清洗或整体重复都不变', () => {
  const snapshot = getDefaultSitePublicConfig()
  const second = getDefaultSitePublicConfig()
  const shared: string[] = []
  /** 递归比对可编辑的对象和数组，记录泄漏引用的完整位置。 */
  function compare(a: unknown, b: unknown, path: string) {
    if (!a || typeof a !== 'object') return
    if (a === b) {
      shared.push(path)
      return
    }
    for (const [key, child] of Object.entries(a)) compare(child, (b as Record<string, unknown>)[key], path + '.' + key)
  }
  compare(snapshot, second, 'root')
  expect(snapshot).toEqual(second)
  expect(shared).toEqual([])
  for (const step of [1, 2, 5, 11]) {
    const items = snapshot.changelogTimeline.filter((_, i) => i % step === 0)
    expect(normalizeChangelogTimeline([...items, ...items])).toEqual(items)
    expect(normalizeChangelogTimeline(JSON.stringify(items))).toEqual(items)
  }
})
