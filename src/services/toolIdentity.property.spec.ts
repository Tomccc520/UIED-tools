/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import { expect, it } from 'vitest'
import { getToolsCate } from '@/components/Tools/tools'
import { toolIcons } from '@/components/Tools/icons'
import { flattenToolsFromCategories, toolEntryKey } from './toolCatalog'
import { deriveRuntimeToolKeyByUrl, resolveToolRuntimeLinkKind } from '@/composables/useToolRuntimeGate'
import { normalizeRuntimeToolKey } from '@/composables/useToolConsume'
import * as sync from '../../scripts/lib/tool-commercial-policy.mjs'
import * as admin from '../../backend/likeadmin-go/admin/src/views/setting/website/composables/tool-catalog-domain'

it('属性｜所有内置 SVG 入口都能解析图标，游戏路由不能混入其他分类', () => {
  const tools = flattenToolsFromCategories(getToolsCate())
  expect(tools.some(tool => tool.url === '/tools/games/memory-card')).toBe(true)
  for (const { logo, url, cate } of tools) {
    if (url.startsWith('/tools/games/')) expect(cate, url).toBe('摸鱼游戏')
    if (typeof logo === 'string') continue
    const icon = toolIcons[logo.name as keyof typeof toolIcons]
    expect(icon?.type, url).toBe('svg')
    expect(icon?.content.trim(), url).toMatch(/^<svg\b[\s\S]*<\/svg>$/)
  }
})

it('属性｜所有内置入口在主站、运营后台和目录同步时生成相同工具键，锚点不改变身份', () => {
  for (const tool of flattenToolsFromCategories(getToolsCate())) {
    const key = sync.deriveToolKeyByUrl(tool.url)
    expect(key, tool.url).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    for (const suffix of ['', '#panel', '#step?next=other']) {
      const url = tool.url + suffix
      expect(admin.deriveToolKeyByUrl(url), url).toBe(key)
      expect(deriveRuntimeToolKeyByUrl(url), url).toBe(key)
    }
  }
})

it('属性｜地址中只把首个问号当作查询分隔符，第二个问号与其转义形式产生相同策略键', () => {
  for (const m of ['alpha', 'b-2', 'z3']) for (const slash of ['', '/', '///']) for (const hash of ['', '#detail']) {
    const addr = '/tools/a' + slash + '?url=first?' + m + '&b=4' + hash
    for (const normalize of [toolEntryKey, admin.normalizeToolRouteMatchKey, sync.normalizeToolRouteMatchKey]) {
      expect(normalize(addr)).toBe('/tools/a?url=first?' + m + '&b=4')
      expect(normalize(normalize(addr))).toBe(normalize(addr))
    }
    for (const derive of [admin.deriveToolKeyByUrl, sync.deriveToolKeyByUrl, deriveRuntimeToolKeyByUrl]) {
      expect(derive(addr)).toBe('a-url-first-' + m + '-b-4')
      expect(derive(addr.replace('first?', 'first%3F'))).toBe(derive(addr))
    }
  }
})

it('属性｜非别名的显式工具键总是字符串，归一化是幂等的，不能解析成 JS 原型属性', () => {
  for (const key of ['constructor', '__proto__', 't-01', 'video-convert', 'ai-work-summary-type-annual']) {
    const expected = key === 'video-convert' ? 'video-format-convert'
      : key === 'ai-work-summary-type-annual' ? 'ai-work-summary-annual' : key
    for (const normalize of [normalizeRuntimeToolKey, admin.normalizeToolKeyText, sync.normalizeCommercialPolicyToolKey]) {
      expect(normalize(' ' + key.toUpperCase() + ' ')).toBe(expected)
      expect(normalize(expected)).toBe(expected)
    }
  }
})

it('属性｜入口协议白名单不区分大小写，内部工具路由始终保留站内导航语义', () => {
  for (const scheme of ['http', 'https', 'mailto', 'tel', 'file', 'data', 'unknown', 'ftp']) {
    for (const prefix of [scheme, scheme.toUpperCase(), scheme[0].toUpperCase() + scheme.slice(1)]) {
      expect(resolveToolRuntimeLinkKind(' ' + prefix + ':example.test ')).toBe(
        ['http', 'https', 'mailto', 'tel'].includes(scheme) ? 'external' : 'unsafe')
    }
  }
  for (const tool of flattenToolsFromCategories(getToolsCate()).filter(item => item.url.startsWith('/tools/'))) {
    expect(resolveToolRuntimeLinkKind(tool.url)).toBe('internal')
  }
})
