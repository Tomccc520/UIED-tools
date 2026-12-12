/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import type { Tool, ToolCategory } from '@/types/tools'

/** 返回完整入口和路径回退键。同源绝对地址兼容相对路径，站外入口始终带来源，避免串用站内策略。 */
function keys(url: string): string[] {
  const raw = String(url || '').trim()
  if (!raw) return []
  try {
    const parsed = new URL(raw, window.location.origin)
    const origin = parsed.origin === window.location.origin ? '' : parsed.origin
    const path = origin + (parsed.pathname.replace(/\/+$/, '') || '/')
    return parsed.search ? [path + parsed.search, path] : [path]
  } catch {
    return [raw.replace(/#.*$/, '').replace(/\/+$/, '')]
  }
}

/** 从后台目录构建头部与搜索共用的状态索引，精确的无参数入口优先于变体的路径回退。 */
export function buildToolRuntimeEntryMap(categories: ToolCategory[]): Map<string, Tool> {
  const map = new Map<string, Tool>()
  const fallback = new Map<string, Tool>()
  for (const category of categories) for (const group of category.list) for (const tool of group.list) {
    const [key, path] = keys(tool.url)
    if (key && !map.has(key)) map.set(key, tool)
    if (path && !fallback.has(path)) fallback.set(path, tool)
  }
  for (const [path, tool] of fallback) if (!map.has(path)) map.set(path, tool)
  return map
}

/** 先查完整地址，再查当前来源下的路径，未登记的入口返回空值。 */
export function findToolRuntimeEntry(map: Map<string, Tool>, url: string): Tool | null {
  for (const key of keys(url)) {
    const item = map.get(key)
    if (item) return item
  }
  return null
}
