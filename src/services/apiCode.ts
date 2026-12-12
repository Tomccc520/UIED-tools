/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */

/** 读取整数业务码及其十进制字符串，缺失或格式异常时返回 0，避免数组和其他类型误判成功。 */
export function readApiCode(value: unknown): number {
  if (typeof value === 'number') return Number.isSafeInteger(value) ? value : 0
  if (typeof value !== 'string') return 0
  const code = Number(value)
  return Number.isSafeInteger(code) && String(code) === value ? code : 0
}
