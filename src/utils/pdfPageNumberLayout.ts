/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-11-25
 */
interface PageNumberMetrics {
  width: number
  ascent: number
  descent: number
}

/** 格式化当前页码；分数样式的分母为文档总页数。 */
export function formatPdfPageNumber(format: string, number: number, totalPages: number) {
  if (format === 'dash') return `- ${number} -`
  if (format === 'page') return `Page ${number}`
  if (format === 'fraction') return `${number} / ${totalPages}`
  return String(number)
}

/** 在可见页面的左下角坐标系中放置文字基线，并限制边距避免将页码移出页面。 */
export function getPdfPageNumberAnchor(
  width: number, height: number, position: string, margin: number, metrics: PageNumberMetrics
) {
  const freeWidth = Math.max(0, width - metrics.width)
  const freeHeight = Math.max(0, height - metrics.ascent - metrics.descent)
  const xMargin = Math.min(freeWidth, margin)
  const yMargin = Math.min(freeHeight, margin)
  const x = position.endsWith('Left') ? xMargin : position.endsWith('Right') ? freeWidth - xMargin : freeWidth / 2
  const y = metrics.descent + (position.startsWith('top') ? freeHeight - yMargin : yMargin)
  return { x, y }
}

/** 将可见页锚点映射回 PDF 裁剪框的原坐标，同时返回抵消页面旋转所需的文字角度。 */
export function getPdfPageNumberPlacement(
  box: { x: number; y: number; width: number; height: number },
  angle: number, position: string, margin: number, metrics: PageNumberMetrics
) {
  const rotation = ((angle % 360) + 360) % 360
  const sideways = rotation === 90 || rotation === 270
  const anchor = getPdfPageNumberAnchor(sideways ? box.height : box.width, sideways ? box.width : box.height, position, margin, metrics)
  switch (rotation) {
    case 90: return { x: box.x + box.width - anchor.y, y: box.y + anchor.x, angle: rotation }
    case 180: return { x: box.x + box.width - anchor.x, y: box.y + box.height - anchor.y, angle: rotation }
    case 270: return { x: box.x + anchor.y, y: box.y + box.height - anchor.x, angle: rotation }
    default: return { x: box.x + anchor.x, y: box.y + anchor.y, angle: 0 }
  }
}
