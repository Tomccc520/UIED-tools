import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import PdfPageNumber from './index.vue'

const runtime = vi.hoisted(() => ({ getDocument: vi.fn(), getPage: vi.fn(), render: vi.fn() }))
vi.mock('vue-router', () => ({ useRoute: () => ({ path: '/tools/pdf-page-number' }) }))
vi.mock('element-plus', () => ({ ElMessage: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@/utils/pdf', () => ({
  getPdfFileError: () => '',
  ensurePdfjsRuntime: async () => ({ getDocument: runtime.getDocument }),
  ensurePdfLibRuntime: vi.fn(),
}))

/** 用真实私有字段模拟 PDF.js 文档，防止普通对象桩掩盖 Vue Proxy 错误。 */
class PrivatePdfDocument {
  #getPage = runtime.getPage

  /** 创建带可区分页数的文档桩。 */
  constructor(public numPages = 2) {}

  /** 使用私有成员获取页面，调用者必须保持原文档实例。 */
  getPage(pageNumber: number) {
    return this.#getPage(pageNumber)
  }
}

let wrapper: VueWrapper | undefined
beforeEach(() => {
  vi.resetAllMocks()
  runtime.getPage.mockResolvedValue({
    getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }),
    render: runtime.render,
  })
  runtime.render.mockReturnValue({ promise: Promise.resolve(), cancel: vi.fn() })
  const canvasContext = { measureText: () => ({ width: 8, fontBoundingBoxAscent: 9, fontBoundingBoxDescent: 3 }), fillText: vi.fn() }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(canvasContext as unknown as CanvasRenderingContext2D)
  wrapper = mount(PdfPageNumber, {
    global: {
      mocks: { $ensureFreeToolTitle: (title: string) => title },
      stubs: {
        ToolsRecommend: true, UsageGuide: true, ElSlider: true, ElInputNumber: true, ElSelect: true,
        ElOption: true, ElRadioGroup: true, ElRadio: true, ElButton: { template: '<button><slot /></button>' },
      },
    },
  })
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  vi.restoreAllMocks()
  vi.useRealTimers()
})

/** 通过文件输入触发页面的实际预览入口。 */
async function selectPdf(name: string) {
  const file = new File(['pdf fixture'], name, { type: 'application/pdf' })
  Object.defineProperty(file, 'arrayBuffer', { value: async () => new ArrayBuffer(4) })
  const input = wrapper!.get('input[type=file]')
  Object.defineProperty(input.element, 'files', { value: [file] })
  await input.trigger('change')
  await flushPromises()
}

describe('PDF 页码预览文档实例', () => {
  it('含私有字段的文档上传后可显示非零页面并翻页', async () => {
    runtime.getDocument.mockReturnValue({ promise: Promise.resolve(new PrivatePdfDocument()), destroy: vi.fn().mockResolvedValue(undefined) })
    await selectPdf('page-numbers.pdf')

    const canvas = wrapper!.get('canvas[aria-label="PDF 页面预览"]').element as HTMLCanvasElement
    expect(canvas.width).toBe(600)
    expect(canvas.height).toBe(800)
    expect(runtime.render).toHaveBeenCalledOnce()
    const next = wrapper!.findAll('button').find(button => button.text() === '下一页')!
    await next.trigger('click')
    await flushPromises()
    expect(runtime.getPage).toHaveBeenLastCalledWith(2)
    expect(runtime.render).toHaveBeenCalledTimes(2)
  })

  it('重新上传后，即使旧 PDF 最晚返回也只渲染新文件', async () => {
    let resolveFirst!: (value: PrivatePdfDocument) => void
    const first = new Promise<PrivatePdfDocument>(resolve => { resolveFirst = resolve })
    const destroyFirst = vi.fn().mockResolvedValue(undefined)
    runtime.getDocument
      .mockReturnValueOnce({ promise: first, destroy: destroyFirst })
      .mockReturnValueOnce({ promise: Promise.resolve(new PrivatePdfDocument(3)), destroy: vi.fn().mockResolvedValue(undefined) })
    await selectPdf('slow.pdf')
    expect(wrapper!.find('[aria-label="正在渲染 PDF"]').exists()).toBe(true)

    await wrapper!.findAll('button').find(button => button.text() === '重新上传')!.trigger('click')
    await selectPdf('current.pdf')
    resolveFirst(new PrivatePdfDocument(5))
    await flushPromises()

    expect(destroyFirst).toHaveBeenCalledOnce()
    expect(wrapper!.text()).toContain('第 1 / 3 页')
    expect(wrapper!.text()).not.toContain('第 1 / 5 页')
    expect(runtime.render).toHaveBeenCalledOnce()
  })

  it('预览超时会结束等待并保留重新上传入口', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const destroy = vi.fn().mockResolvedValue(undefined)
    runtime.getDocument.mockReturnValue({ promise: new Promise(() => {}), destroy })
    await selectPdf('stalled.pdf')
    expect(wrapper!.find('[aria-label="正在渲染 PDF"]').exists()).toBe(true)

    await vi.advanceTimersByTimeAsync(15_000)

    expect(destroy).toHaveBeenCalledOnce()
    expect(wrapper!.find('[aria-label="正在渲染 PDF"]').exists()).toBe(false)
    expect(wrapper!.get('[role="alert"]').text()).toContain('PDF 预览超时')
    const buttons = wrapper!.findAll('button')
    expect(buttons.find(button => button.text() === '添加页码并下载')!.attributes('disabled')).toBeDefined()
    expect(buttons.find(button => button.text() === '重新上传')!.attributes('disabled')).toBeUndefined()
  })
})
