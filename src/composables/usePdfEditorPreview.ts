/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-11-25
 */
import { nextTick, onBeforeUnmount, ref, shallowRef, type Ref } from 'vue'
import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist'
import { ensurePdfjsRuntime } from '@/utils/pdf'

/** 管理单文件 PDF 编辑器的文档和预览，清空、换文件及卸载后废弃旧结果。 */
export function usePdfEditorPreview(canvasRef: Ref<HTMLCanvasElement | null>) {
  const file = shallowRef<File | null>(null)
  const previewPage = shallowRef<PDFPageProxy | null>(null)
  const currentPage = ref(1)
  const totalPages = ref(0)
  const previewScale = ref(1)
  const rendering = ref(false)
  const previewError = ref('')
  let version = 0
  let loadingTask: PDFDocumentLoadingTask | undefined
  let document: PDFDocumentProxy | undefined
  let renderTask: RenderTask | undefined
  let timeout: ReturnType<typeof setTimeout> | undefined

  /** 作废旧任务的所有回调，并取消页面绘制、释放文档及 Worker。 */
  function release() {
    version++
    clearTimeout(timeout)
    renderTask?.cancel()
    renderTask = undefined
    if (loadingTask) void loadingTask.destroy().catch(() => undefined)
    loadingTask = undefined
    document = undefined
    previewPage.value = null
    currentPage.value = 1
    totalPages.value = 0
    previewScale.value = 1
    rendering.value = false
  }

  /** 清空当前文件和错误提示；卸载也沿用相同的资源释放路径。 */
  function clearFile() {
    release()
    file.value = null
    previewError.value = ''
  }

  /** 开始一次有限的预览操作，超时结束等待并禁止导出当前结果。 */
  function startPreview() {
    const request = version
    rendering.value = true
    clearTimeout(timeout)
    timeout = setTimeout(() => {
      if (version !== request) return
      release()
      previewError.value = 'PDF 预览超时，请重新上传或拆分文件后重试。'
    }, 15_000)
    return request
  }

  /** 仅在请求仍有效时发布页面、尺寸及翻页状态，避免快速换文件后出现串页。 */
  async function renderPage(source: PDFDocumentProxy, pageNumber: number, request: number) {
    const page = await source.getPage(pageNumber)
    if (request !== version) return
    const canvas = canvasRef.value
    const context = canvas?.getContext('2d')
    if (!canvas || !context) throw new Error('无法创建 PDF 预览画布')
    const { width, height } = page.getViewport({ scale: 1 })
    if (!(width > 0 && height > 0)) throw new Error('PDF 页面尺寸无效')
    const scale = Math.min(600 / width, 1100 / height)
    const viewport = page.getViewport({ scale })
    canvas.width = Math.max(1, Math.round(viewport.width))
    canvas.height = Math.max(1, Math.round(viewport.height))

    renderTask = page.render({ canvasContext: context, viewport })
    await renderTask.promise
    if (request !== version) return
    renderTask = undefined
    previewScale.value = scale
    previewPage.value = page
    currentPage.value = pageNumber
  }

  /** 处理有效请求的完成或失败，已取消请求不能覆盖新预览状态。 */
  function finishPreview(request: number, failed = false) {
    if (request !== version) return
    clearTimeout(timeout)
    rendering.value = false
    if (failed) {
      release()
      previewError.value = 'PDF 预览失败，请确认文件未损坏且无打开密码后重新上传。'
    }
  }

  /** 读取新 PDF 并渲染第一页，画布创建与文档加载均受本次请求生命周期约束。 */
  async function loadFile(source: File) {
    release()
    file.value = source
    previewError.value = ''
    const request = startPreview()
    try {
      const runtime = await ensurePdfjsRuntime()
      if (request !== version) return
      const data = await source.arrayBuffer()
      if (request !== version) return
      loadingTask = runtime.getDocument(data)
      const loadedDocument = await loadingTask.promise
      if (request !== version) return
      document = loadedDocument
      if (document.numPages < 1) throw new Error('PDF 没有可预览的页面')
      await nextTick()
      if (request !== version) return
      await renderPage(loadedDocument, 1, request)
      if (request === version) totalPages.value = loadedDocument.numPages
      finishPreview(request)
    } catch {
      finishPreview(request, true)
    }
  }

  /** 等当前页渲染结束后再翻页，避免 PDF.js 并发绘制同一画布。 */
  async function changePage(delta: number) {
    const page = currentPage.value + delta
    if (rendering.value || !document || page < 1 || page > totalPages.value) return
    const request = startPreview()
    try {
      await renderPage(document, page, request)
      finishPreview(request)
    } catch {
      finishPreview(request, true)
    }
  }

  onBeforeUnmount(clearFile)
  return { file, previewPage, currentPage, totalPages, previewScale, rendering, previewError, loadFile, changePage, clearFile }
}
