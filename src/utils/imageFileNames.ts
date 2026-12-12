/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */

import { createNameAllocator } from './uniqueNames.ts'

/** 仅规范化冲突检测键，输出文件名保留原始大小写和字符拼写。 */
const keyOf = (name: string) => name.normalize('NFC').toLowerCase()

/**
 * 为一批文件分配安全的平级名称，记录每个原名下一次可尝试的编号。
 * @param files 按上传顺序排列的文件
 * @param prefix 压缩工具等使用的固定前缀
 * @param outputFormat 指定转换后的扩展名，不传则保留最后一段扩展名
 * @returns 与输入一一对应的名称，已有编号和临时生成的编号共享占用表
 */
export function imageFileNames<T extends { name: string }>(
  files: readonly T[], prefix: string, outputFormat?: (file: T) => string
): string[] {
  const allocate = createNameAllocator(keyOf)
  return files.map(file => {
    const safe = file.name.replace(/[\\/\x00-\x1f]/g, '_') || 'image'
    const dot = safe.lastIndexOf('.')
    const stem = prefix + (dot > 0 ? safe.slice(0, dot) : safe)
    const ext = outputFormat ? '.' + outputFormat(file) : dot > 0 ? safe.slice(dot) : ''
    return allocate(stem + ext, n => stem + ' (' + n + ')' + ext)
  })
}
