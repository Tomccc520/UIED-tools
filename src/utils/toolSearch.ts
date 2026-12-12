/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-03-18
 */
import type { Tool } from '@/types/tools'

const SEARCH_SYNONYM_GROUPS = [
  ['图片', '图像', '照片', 'image', 'photo'],
  ['压缩', '缩小', '减小', 'compress'],
  ['抠图', '去背景', '移除背景', '背景移除', 'matting'],
  ['二维码', 'qr', 'qrcode'],
  ['视频', '影片', 'video'],
  ['音频', '声音', 'audio'],
  ['人工智能', '智能', 'ai'],
  ['格式化', '美化', 'format'],
  ['转换', '转化', 'convert']
]

/**
 * 归一化搜索文本
 * @description 统一小写、去空白，降低中英文混排查询的匹配噪音
 * @param value 原始文本
 * @returns 归一化后的文本
 */
const normalizeText = (value: string): string => {
  return String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, '')
    .trim()
}

/** 已归一化的同义词组只需准备一次。 */
const concepts = SEARCH_SYNONYM_GROUPS.map(group => group.map(normalizeText))

/** 切分输入、补充同义词并提取需要同时命中的概念，仅对查询本身执行一次。 */
function parseQuery(raw: string) {
  const query = normalizeText(raw)
  const tokens = new Set(String(raw || '').toLowerCase().split(/[\s,，。.!！？;；、/\\|_-]+/).map(normalizeText))
  tokens.add(query)
  const required: string[][] = []
  for (const group of concepts) {
    const detected = group.some(term => query.includes(term))
    if (detected) required.push(group)
    if (detected || group.some(term => tokens.has(term))) {
      for (const term of group) tokens.add(term)
    }
  }
  return { query, required, tokens: [...tokens].filter(token => token.length >= 2) }
}

/** 去掉链接的锚点与查询参数，沿用搜索建议按主路径去重的约定。 */
const normalizeToolUrl = (url: string) => (url || '').split(/[?#]/, 1)[0].trim()

/** 生成只属于本次目录快照的检索字段，不在全局缓存查询或可变工具。 */
function indexTool(tool: Tool) {
  const title = normalizeText(tool.title)
  const desc = normalizeText(tool.desc)
  const cate = normalizeText(tool.cate)
  const tags = (tool.tags || []).map(normalizeText).filter(Boolean)
  const metadata = normalizeText([tool.toolKey, tool.seoTitle, tool.seoKeywords, tool.seoDescription].filter(Boolean).join(' '))
  return { tool, title, desc, cate, tags, metadata, text: title + desc + cate + tags.join('') + metadata }
}

/** 对同一份工具快照按字段加权评分。新品仅作加分，不能单独产生匹配。 */
function scoreTool(item: ReturnType<typeof indexTool>, input: ReturnType<typeof parseQuery>) {
  const { tool, title, desc, cate, tags, metadata, text } = item
  const { query, tokens, required } = input
  for (const group of required) if (!group.some(term => text.includes(term))) return 0
  let score = 0
  if (title === query) score += 140
  if (title.startsWith(query)) score += 90
  if (title.includes(query)) score += 70
  if (desc.includes(query)) score += 36
  if (cate.includes(query)) score += 24
  if (tags.some(tag => tag.includes(query))) score += 40
  if (metadata.includes(query)) score += 28
  for (const token of tokens) {
    if (title.includes(token)) score += 24
    if (desc.includes(token)) score += 14
    if (cate.includes(token)) score += 12
    if (tags.some(tag => tag.includes(token))) score += 18
    if (metadata.includes(token)) score += 10
  }
  return score ? score + (tool.isNew ? 2 : 0) - (Number(tool.status) === 0 ? 8 : 0) : 0
}

/** 创建可重复查询的目录索引；工具内容或顺序变化时需重新创建。 */
export function createToolSearch(tools: Tool[]) {
  const index = tools.map(indexTool)
  /** 按分数、标题长度和原顺序返回不超过指定数量的唯一候选。 */
  return (query: string, limit = 12): Tool[] => {
    if (!query || !(limit >= 1)) return []
    const input = parseQuery(query)
    if (!input.query) return []
    const hits: { tool: Tool; score: number }[] = []
    for (const item of index) {
      const score = scoreTool(item, input)
      if (score > 0) hits.push({ tool: item.tool, score })
    }
    hits.sort((a, b) => b.score - a.score || (a.tool.title || '').length - (b.tool.title || '').length)
    return mergeToolSuggestions([hits.map(hit => hit.tool)], limit)
  }
}

/** 单次搜索入口使用当前字段即时生成索引，避免调用方原地编辑后读取旧值。 */
export const searchToolsByQuery = (tools: Tool[], query: string, limit = 12): Tool[] =>
  Array.isArray(tools) && query?.trim() ? createToolSearch(tools)(query, limit) : []

/**
 * 组装 AI 搜索上下文
 * @description 将工具列表压缩为模型可读文本，控制上下文长度
 * @param tools 工具列表
 * @returns 工具上下文文本
 */
export const buildToolsPromptContext = (tools: Tool[]): string => {
  if (!tools.length) {
    return '- 暂无可用工具数据'
  }

  return tools
    .map(tool => `- ${tool.title}: ${tool.desc || '暂无描述'} [${tool.url}]`)
    .join('\n')
}

/**
 * 合并并去重工具建议
 * @description 按传入顺序合并多个候选列表，保证建议结果稳定
 * @param sourceLists 候选工具列表数组
 * @param limit 返回数量上限
 * @returns 去重后的工具建议
 */
export const mergeToolSuggestions = (sourceLists: Tool[][], limit: number = 5): Tool[] => {
  const count = Math.floor(limit)
  if (!(count > 0)) return []
  const merged: Tool[] = []
  const seenUrls = new Set<string>()

  for (const list of sourceLists) {
    for (const tool of list) {
      const normalizedUrl = normalizeToolUrl(tool.url)
      if (!normalizedUrl || seenUrls.has(normalizedUrl)) continue
      seenUrls.add(normalizedUrl)
      merged.push(tool)
      if (merged.length >= count) {
        return merged
      }
    }
  }

  return merged
}
