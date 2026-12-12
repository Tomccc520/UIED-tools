/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import { it, expect } from 'vitest'
import { buildTimelineAnchors } from './changelogAnchors'
import { getDefaultSitePublicConfig } from '@/services/siteConfig'

it('属性｜标点、大小写、默认编号和预占后缀碰撞时，锚点唯一且增加新版本不改变任何前缀', () => {
  const ids = ['v1.0', 'V1-0', 'v1-0-2', 'v1-0-3', '', '新版', 'timeline-3']
  for (const a of ids) for (const b of ids) for (const c of ids) {
    const entries = [a, b, c, a, b].map(id => ({ id, version: '开发版' }))
    const anchors = [...buildTimelineAnchors(entries).values()]
    expect(new Set(anchors).size).toBe(entries.length)
    expect(anchors.every(id => /^[a-z0-9_-]+$/.test(id))).toBe(true)
    expect([...buildTimelineAnchors(entries.slice(0, 3)).values()]).toEqual(anchors.slice(0, 3))
  }
})

it('属性｜保留内置版本已有的首个锚点，筛选后仍能按对象定位', () => {
  const list = getDefaultSitePublicConfig().changelogTimeline
  const map = buildTimelineAnchors(list)
  const seen = new Set<string>()
  for (const [i, entry] of list.entries()) {
    const key = (entry.id || entry.version).trim().replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'timeline-' + (i + 1)
    if (!seen.has(key)) expect(map.get(entry)).toBe(key)
    seen.add(key)
  }
  expect(new Set(map.values()).size).toBe(list.length)
  for (const interval of [1, 2, 7, 15]) {
    const selected = list.filter((_, i) => i % interval === 0)
    expect(selected.map(row => map.get(row))).toEqual([...map.values()].filter((_, i) => i % interval === 0))
  }
})
