/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import { afterEach, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import AIMattingHub from './AIMattingHub.vue'

const mocks = vi.hoisted(() => ({ submit: vi.fn(), success: vi.fn(), error: vi.fn() }))
vi.mock('vue-router', () => ({ useRoute: () => ({ query: {}, path: '/tools/ai/matting-hub' }) }))
vi.mock('@/components/Common/ToolsRecommend.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/services/matting', () => ({ requestMattingImage: mocks.submit, warmupMattingProvider: vi.fn() }))
vi.mock('element-plus', () => ({ ElMessage: { success: mocks.success, error: mocks.error, warning: vi.fn() } }))

/** 手动决定每次请求的返回时刻和结果，故意允许已取消请求迟到。 */
function pending() {
  let resolve!: (blob: Blob) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<Blob>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

/** 使用真实的上传输入和对比控件，记录页面创建和清理的所有本地预览。 */
function setup() {
  mocks.submit.mockReset()
  mocks.success.mockClear()
  mocks.error.mockClear()
  const released = vi.fn()
  const urls = new Map<Blob, string>()
  vi.stubGlobal('URL', class extends URL {
    /** 赋予每次创建的预览可追踪的标识。 */
    static createObjectURL(input: Blob) {
      const url = 'blob:case-' + urls.size
      urls.set(input, url)
      return url
    }
    static revokeObjectURL = released
  })
  const wrapper = mount(AIMattingHub, { global: {
    mocks: { $ensureFreeToolTitle: (title: string) => title },
    stubs: { RouterLink: true, ElButton: { template: '<button><slot /></button>' } }
  } })
  /** 按按钮文案点击实际控件。 */
  const click = (label: RegExp) => wrapper.findAll('button').find(button => label.test(button.text()))!.trigger('click')
  /** 用同名、不同内容的文件触发更换，确保文件名不能充当请求身份。 */
  async function upload(content: string) {
    const input = wrapper.get('input[type="file"]')
    Object.defineProperty(input.element, 'files', { configurable: true, value: [new File([content], 'a.png', { type: 'image/png' })] })
    await input.trigger('change')
    await click(/^开始/)
  }
  return { wrapper, urls, released, click, upload }
}

afterEach(() => vi.unstubAllGlobals())

it('属性｜更换同名图片后只交付新文件结果，迟到的成功或失败不改变新任务状态', async () => {
  for (const order of [[0, 1], [1, 0]]) for (let mask = 0; mask < 4; mask++) {
    const { wrapper, urls, released, upload } = setup()
    const jobs = [pending(), pending()]
    const blobs = [new Blob(['old']), new Blob(['new'])]
    jobs.forEach(job => mocks.submit.mockReturnValueOnce(job.promise))
    try {
      await upload('a')
      await upload('b')
      let done = false
      for (const i of order) {
        if (mask & (1 << i)) jobs[i].reject(new Error('模拟失败'))
        else jobs[i].resolve(blobs[i])
        await flushPromises()
        if (i === 1) done = true
        expect(wrapper.text().includes('AI 抠图处理中')).toBe(!done)
        expect(mocks.success).toHaveBeenCalledTimes(Number(done && !(mask & 2)))
        expect(mocks.error).toHaveBeenCalledTimes(Number(done && (mask & 2) !== 0))
        expect(urls.has(blobs[0])).toBe(false)
        if (done && !(mask & 2)) expect(wrapper.get('.compare-after img').attributes('src')).toBe(urls.get(blobs[1]))
      }
    } finally { wrapper.unmount() }
    expect(released.mock.calls.flat().sort()).toEqual([...urls.values()].sort())
  }
})

it('属性｜清空或卸载以后旧请求不生成对象地址，也不触发成功提示', async () => {
  for (const clear of [true, false]) {
    const { wrapper, urls, upload, click } = setup()
    const job = pending()
    mocks.submit.mockReturnValueOnce(job.promise)
    await upload('source')
    if (clear) await click(/^清空$/)
    else wrapper.unmount()
    job.resolve(new Blob(['old']))
    await flushPromises()
    expect(urls.size).toBe(1)
    expect(mocks.success).not.toHaveBeenCalled()
    if (clear) wrapper.unmount()
  }
})

it('属性｜滑杆位置、裁剪百分比和原图分界始终互补，完整覆盖两个端点', async () => {
  const { wrapper, upload } = setup()
  mocks.submit.mockResolvedValue(new Blob(['result']))
  try {
    await upload('file')
    await flushPromises()
    for (let n = 0; n <= 100; n++) {
      await wrapper.get('input[type="range"]').setValue(String(n))
      expect(wrapper.get<HTMLElement>('.compare-line').element.style.left).toBe(n + '%')
      expect(wrapper.get<HTMLElement>('.compare-after').element.style.clipPath).toMatch(new RegExp('inset\\(0(px)? ' + (100 - n) + '%'))
    }
  } finally { wrapper.unmount() }
})
