// @vitest-environment jsdom
/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import { describe, expect, it, vi } from 'vitest'
import { createPinia } from 'pinia'
import { getToolsCate } from '@/components/Tools/tools'
import { useToolsStore } from '@/store/modules/tools'
import type { Tool, ToolCategory } from '@/types/tools'
import { buildHotTools, createToolLookup, findToolByUrl, flattenToolsFromCategories, getRelatedToolsFromCategories, getUtilityToolsFromCategories } from './toolCatalog'
import { buildToolRuntimeEntryMap, findToolRuntimeEntry } from './toolRuntimeLinks'
import { mergeToolSuggestions, searchToolsByQuery } from '@/utils/toolSearch'

vi.mock('@/api/webinfo', () => ({ getWebInfo: vi.fn() }))

/** 从有序地址构造两组交叉分类，交替标为新品，便于枚举分类和去重的相互影响。 */
function makeTree(urls: string[]): ToolCategory[] {
  return [{ id: 1, title: '工具', list: [{ id: 2, title: '默认', list: urls.map((url, id) => ({
    id, url, title: '工具' + id, desc: '', logo: '', isNew: id % 2 === 1, cate: id % 2 ? '甲' : '乙'
  })) }] }]
}

describe('目录查找和入口推荐的属性', () => {
  const prefixes = ['/tools/a', '/tools/b', '/tools/a?mode=pro', '/tools/a?from=a?b', '/tools/a?from=a?c']
  it('精确入口优先，只有无精确项时才回退第一条同路径记录，哈希不改变身份', () => {
    for (const first of prefixes) for (const second of prefixes) for (const query of prefixes) {
      const urls = [first, second]
      const exact = urls.indexOf(query)
      const expected = exact < 0 ? urls.findIndex(url => url.split('?')[0] === query.split('?')[0]) : exact
      const tree = makeTree(urls)
      for (const actual of [findToolByUrl(tree, query + '#详情'), createToolLookup(tree)(query + '#详情')]) {
        expect(actual?.id ?? -1, JSON.stringify({ urls, query })).toBe(expected)
      }
    }
  })

  it('全部内置入口的索引与顺序查找等价，独立 Pinia 状态更新后不会命中旧记录', () => {
    const builtin = getToolsCate()
    const find = createToolLookup(builtin)
    for (const tool of flattenToolsFromCategories(builtin)) {
      expect(find(tool.url), tool.url).toEqual(findToolByUrl(builtin, tool.url))
    }
    const store = useToolsStore(createPinia())
    const second = useToolsStore(createPinia())
    second.cates = makeTree(['/tools/a'])
    for (const url of prefixes) {
      store.cates = makeTree([url])
      const item = store.cates[0].list[0].list[0]
      const snapshot = store.lookupTool(url)!
      snapshot.title = '不回写原目录'
      expect(store.lookupTool(url)?.title).toBe('工具0')
      item.title = '更新'
      item.status = 0
      expect(store.lookupTool(url)).toMatchObject({ title: '更新', status: 0 })
      item.url = '/tools/other'
      expect(store.lookupTool(url)).toBeNull()
      expect(store.lookupTool('/tools/other')?.title).toBe('更新')
      expect(second.lookupTool('/tools/a')?.title).toBe('工具0')
      store.$reset()
      expect(store.lookupTool('/tools/other')).toBeNull()
    }
  })

  it('头部与搜索只在同来源下回退，精确入口和关闭策略在任意顺序下优先', () => {
    const all = ['/tools/a?mode=pro', '/tools/a', 'https://example.org/tools/a']
    for (const first of all) for (const second of all.filter(url => url !== first)) {
      const urls = [...new Set([first, second, ...all])]
      const tree = makeTree(urls)
      const tools = tree[0].list[0].list
      const bare = tools[urls.indexOf('/tools/a')]
      Object.assign(bare, { status: 0, consumePoints: 0, memberFree: false, allowAnonymousPreview: false })
      const map = buildToolRuntimeEntryMap(tree)
      for (const url of ['/tools/a', '/tools/a/#tab', window.location.origin + '/tools/a?from=bar']) {
        expect(findToolRuntimeEntry(map, url)).toBe(bare)
      }
      expect(findToolRuntimeEntry(map, '/tools/a?mode=pro#page')).toBe(tools[urls.indexOf(all[0])])
      expect(findToolRuntimeEntry(map, 'https://example.org/tools/a?from=1')).toBe(tools[urls.indexOf(all[2])])
      expect(findToolRuntimeEntry(map, 'https://another.example/tools/a')).toBeNull()
      const hot = buildHotTools([{ link: bare.url, title: '推荐', desc: '' }], tree, 500, () => false)
      expect(hot[0]).toMatchObject({ status: 0, consumePoints: 0, memberFree: false, allowAnonymousPreview: false })
    }
  })

  it('跨分类与热门分组时同一入口只出现一次，保留不同功能参数', () => {
    for (const a of prefixes) for (const b of prefixes) {
      const tree = makeTree(['/tools/current', a, b, b + '#tab', a + '#view'])
      const related = getRelatedToolsFromCategories(tree, '/tools/current', 5, 5)
      const utility = getUtilityToolsFromCategories(tree, 8)
      expect(related.map(t => t.url.split('#')[0]).sort()).toEqual([...new Set([a, b])].sort())
      expect(utility.map(t => t.url.split('#')[0]).sort()).toEqual([...new Set(['/tools/current', a, b])].sort())
    }
  })

  it('任意有限上限均不得超量，空地址不能占一个结果，新品标记不能使无关工具命中', () => {
    const items: Tool[] = makeTree(['', ...prefixes])[0].list[0].list
    for (const limit of [-2, 0, 0.5, 1, 1.2, 2, 5, NaN]) {
      for (const result of [searchToolsByQuery(items, '工具', limit), mergeToolSuggestions([items, items], limit)]) {
        expect(result.length).toBeLessThanOrEqual(Math.max(0, Math.floor(limit)) || 0)
        expect(result.every(t => t.url)).toBe(true)
      }
    }
    expect(searchToolsByQuery(items, '没有这个词')).toEqual([])
  })
})
