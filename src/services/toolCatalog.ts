/**
 * @description 工具目录查找与推荐。完整入口保留功能参数，普通路径用于兼容旧链接。
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-04-05
 */
import type { Tool, ToolCategory, ToolSubCategory } from '@/types/tools'
import type { SiteHotToolItem } from './siteConfig'

import { toolEntryKey } from '../utils/toolEntry.mjs'

export { toolEntryKey }

interface CatalogEntry {
  tool: Tool
  group: ToolSubCategory
}

/** 按分类原始顺序遍历目录项，延迟到命中后再复制工具字段。 */
function* entries(categories: ToolCategory[]) {
  for (const category of categories) for (const group of category.list) {
    for (const tool of group.list) yield { tool, group }
  }
}

/** 根据工具字段和所属小类生成与原目录隔离的顶层记录。 */
function materialize({ tool, group }: CatalogEntry): Tool {
  return { ...tool, cate: tool.cate || group.title, cateId: tool.cateId || group.id }
}

/** 展开分类树并补齐小类名称与编号。 */
export const flattenToolsFromCategories = (categories: ToolCategory[]): Tool[] =>
  Array.from(entries(categories), materialize)

/** 为一份目录创建精确键与路径索引，重复键保留首次出现者。由调用方按目录更新重建。 */
export function createToolLookup(categories: ToolCategory[]) {
  const exact = new Map<string, CatalogEntry>()
  const fallback = new Map<string, CatalogEntry>()
  for (const entry of entries(categories)) {
    const key = toolEntryKey(entry.tool.url)
    const path = key.split('?', 1)[0]
    if (!path) continue
    if (!exact.has(key)) exact.set(key, entry)
    if (!fallback.has(path)) fallback.set(path, entry)
  }
  /** 返回完整入口的首条记录。默认兼容同路径变体，SEO 只读取明确登记的入口。 */
  return (url: string, mode: 'exact' | 'path' = 'path'): Tool | null => {
    const key = toolEntryKey(url)
    const entry = exact.get(key) ?? (mode === 'path' ? fallback.get(key.split('?', 1)[0]) : undefined)
    return entry ? materialize(entry) : null
  }
}

/** 单次查询按顺序查找，不为只访问一次的目录分配全量索引。 */
export function findToolByUrl(categories: ToolCategory[], url: string): Tool | null {
  const key = toolEntryKey(url)
  const path = key.split('?', 1)[0]
  if (!path) return null
  let fallback: Tool | null = null
  for (const entry of entries(categories)) {
    const candidate = toolEntryKey(entry.tool.url)
    if (candidate === key) return materialize(entry)
    if (!fallback && candidate.split('?', 1)[0] === path) fallback = materialize(entry)
  }
  return fallback
}

/** 将运营推荐与目录状态合并，保留各入口原有的默认编号与外链规则。 */
export function buildHotTools(
  items: SiteHotToolItem[], categories: ToolCategory[], baseId: number, isExternal: (url: string) => boolean
): Tool[] {
  if (!items.length) return []
  const find = createToolLookup(categories)
  return items.map(({ title, desc, link }, i) => {
    const tool = find(link)
    return {
      id: tool?.id || baseId + i, title: tool?.title || title, desc: desc || tool?.desc || title, url: link,
      logo: tool?.logo || { type: 'svg', name: 'palette' }, cate: tool?.cate || '热门工具',
      isExternal: tool?.isExternal ?? isExternal(link),
      toolKey: tool?.toolKey, consumePoints: tool?.consumePoints, memberFree: tool?.memberFree,
      status: tool?.status, remark: tool?.remark, needLogin: tool?.needLogin,
      allowAnonymousPreview: tool?.allowAnonymousPreview, commercialTier: tool?.commercialTier,
      memberCore: tool?.memberCore, policyVersion: tool?.policyVersion
    }
  })
}

/** 按优先级向同一结果追加至多 limit 个不同入口，跨组去重并跳过不可打开的地址。 */
function take(
  source: Iterable<Tool>, limit: number, seen = new Set<string>()
): Tool[] {
  const result: Tool[] = []
  const count = Math.floor(limit)
  if (!(count > 0)) return result
  for (const tool of source) {
    const key = toolEntryKey(tool.url)
    if (!key || seen.has(key)) continue
    seen.add(key)
    result.push(tool)
    if (result.length === count) break
  }
  return result
}

/** 先选同类，再选其他类别，避免同一工具以两个分类重复出现。 */
export function getRelatedToolsFromCategories(
  categories: ToolCategory[], currentPath: string, sameLimit = 6, otherLimit = 2
): Tool[] {
  const current = findToolByUrl(categories, currentPath)
  const seen = new Set([toolEntryKey(currentPath), toolEntryKey(current?.url || '')])
  if (!current) return take(candidates(categories), sameLimit + otherLimit, seen)
  const cate = current.cate?.trim()
  /** 按类别筛选目录，保留配置顺序。 */
  const same = (item: Tool) => Boolean(cate && item.cate?.trim() === cate)
  return [
    ...take(candidates(categories, same), sameLimit, seen),
    ...take(candidates(categories, item => !same(item)), otherLimit, seen)
  ]
}

/** 逐项选择工具，调用者取满即可停止展开其余分类。 */
function* candidates(categories: ToolCategory[], predicate?: (tool: Tool) => boolean) {
  for (const entry of entries(categories)) {
    const item = materialize(entry)
    if (!predicate || predicate(item)) yield item
  }
}

/** 返回指定数量的其他工具，沿用后台顺序，排除当前入口。 */
export const getRandomToolsFromCategories = (categories: ToolCategory[], limit = 8, excludePath = '') =>
  take(candidates(categories), limit, new Set([toolEntryKey(excludePath)]))

/** 新品优先，组内按发布时间排序，每条记录只解析一次日期。 */
export function getNewToolsFromCategories(categories: ToolCategory[], limit = 8): Tool[] {
  const sorted = Array.from(candidates(categories), tool => ({ tool, time: Date.parse(tool.releaseDate || '') || 0 }))
    .sort((a, b) => Number(!!b.tool.isNew) - Number(!!a.tool.isNew) || b.time - a.time)
  return take(sorted.map(item => item.tool), limit)
}

/** 从常驻工具开始选取，数量不足时再按原顺序补齐，不再逐项查找候选数组。 */
export function getUtilityToolsFromCategories(categories: ToolCategory[], limit = 8): Tool[] {
  const seen = new Set<string>()
  const preferred = take(candidates(categories, tool =>
    !tool.isNew && !tool.tags?.includes('热门') && !tool.tags?.includes('推荐')), limit, seen)
  return preferred.concat(take(candidates(categories), limit - preferred.length, seen))
}
