/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */

// 主站、后台和 Node 同步脚本共用纯函数，显式别名以外的键不读取对象原型。
const aliases = new Map([
  ['ai-work-summary-type-annual', 'ai-work-summary-annual'],
  ['video-convert', 'video-format-convert']
])

/** 统一工具键大小写及历史别名，不改写任何其他显式配置的键。 */
export function normalizeToolKey(value) {
  const key = String(value || '').trim().toLowerCase()
  return aliases.get(key) ?? key
}

/** 以首个问号为界，去除锚点和路径尾斜杠，查询值里的问号仍属于参数。 */
export function toolEntryKey(value) {
  const raw = String(value || '').trim().split('#', 1)[0].trim()
  const at = raw.indexOf('?')
  const path = at < 0 ? raw : raw.slice(0, at)
  const query = at < 0 ? '' : raw.slice(at + 1).trim()
  return (path === '/' ? path : path.replace(/\/+$/, '')) + (query ? '?' + query : '')
}

/** 仅在明确允许按工具主路径匹配时忽略业务参数。 */
export function toolEntryPath(value) {
  const path = String(value || '').split(/[?#]/, 1)[0].trim()
  return path === '/' ? path : path.replace(/\/+$/, '')
}

/** 为未配置显式工具键的入口生成标识，保持参数顺序，将编码前后的同一参数解码为相同文本。 */
export function deriveToolKey(value) {
  const key = toolEntryKey(value)
  const at = key.indexOf('?')
  const path = (at < 0 ? key : key.slice(0, at)).replace(/^\/tools\//, '')
  const parts = [path]
  if (at >= 0) {
    for (const [name, data] of new URLSearchParams(key.slice(at + 1))) parts.push(name, data)
  }
  return normalizeToolKey(parts.join('-').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, ''))
}
