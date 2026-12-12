/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import { createNameAllocator } from '@/utils/uniqueNames'

/** 按完整时间线顺序分配唯一锚点。筛选和只显示最近版本时仍使用完整映射，不依赖展示下标。 */
export function buildTimelineAnchors<T extends { id?: string, version: string }>(entries: T[]) {
  const allocate = createNameAllocator(value => value)
  const result = new Map<T, string>()
  entries.forEach((entry, i) => {
    const candidate = String(entry.id || entry.version || '').trim()
    const raw = candidate.replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'timeline-' + (i + 1)
    result.set(entry, allocate(raw, n => raw + '-' + n))
  })
  return result
}
