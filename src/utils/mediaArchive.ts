/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-11-25
 */

/** 将已编码的图片等媒体直接写入 ZIP；按需加载打包器，避免再次对媒体做 DEFLATE。 */
export async function buildMediaArchive(entries: readonly { name: string; blob: Blob }[], folderName?: string) {
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  const folder = folderName ? zip.folder(folderName)! : zip
  for (const { name, blob } of entries) folder.file(name, blob)
  return zip.generateAsync({ type: 'blob', compression: 'STORE', streamFiles: true })
}

/** 触发 Blob 下载并延后回收临时地址，给浏览器留出读取文件的时间。 */
export function downloadMediaBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  try {
    link.click()
  } finally {
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1500)
  }
}
