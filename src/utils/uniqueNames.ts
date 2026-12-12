/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */

/**
 * 在一个批次内分配不重名的字符串，不重复检查已经占用的编号。
 * @param keyOf 比较名称时的规范化函数
 * @returns 分配器接受原名和编号生成函数，后者需为不同正整数返回不同的规范化键
 */
export function createNameAllocator(keyOf: (name: string) => string) {
  const next = new Map<string, number>()
  /** 原名尚未占用时直接保留，否则从上次的下一编号开始跳过已有名字。 */
  return (raw: string, numbered: (n: number) => string): string => {
    const key = keyOf(raw)
    let suffix = next.get(key)
    if (suffix === undefined) {
      next.set(key, 2)
      return raw
    }
    let candidate: string
    let candidateKey: string
    do {
      candidate = numbered(suffix++)
      candidateKey = keyOf(candidate)
    } while (next.has(candidateKey))
    next.set(key, suffix)
    next.set(candidateKey, 2)
    return candidate
  }
}
