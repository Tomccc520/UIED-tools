/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */

import { readApiCode } from './apiCode'

/** 解析旧版直链及多种接口字段，只接受有效的成功状态和无内嵌凭据的 HTTPS 图片地址。 */
export function parseWallpaperResponse(data: unknown): string {
  const record = data && typeof data === 'object' ? data as Record<string, unknown> : {}
  if (record.code !== undefined && readApiCode(record.code) !== 200) throw new Error('壁纸接口返回业务错误')
  const raw = typeof data === 'string' ? data : record.imgurl || record.url || record.data
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('壁纸地址缺失')
  const image = new URL(raw)
  if (image.protocol === 'http:' && image.host === 'www.wudada.online') image.protocol = 'https:'
  if (image.protocol !== 'https:' || image.username || image.password) throw new Error('壁纸地址不可用')
  return image.href
}

/** 调用原有的随机壁纸服务，允许页面在超时或退出时取消查询。 */
export async function fetchWallpaper(signal: AbortSignal): Promise<string> {
  const response = await fetch('https://www.wudada.online/Api/ScTp', { cache: 'no-store', signal })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return parseWallpaperResponse(await response.json())
}
