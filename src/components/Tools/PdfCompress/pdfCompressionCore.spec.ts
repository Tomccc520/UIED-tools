// @vitest-environment node
/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-10-29
 */
import { describe, expect, it } from 'vitest'
import { degrees, PDFDocument, PDFName, PDFString, StandardFonts } from 'pdf-lib'
import createQpdf from '@neslinesli93/qpdf-wasm'
import * as pdfjs from 'pdfjs-dist'
import { compressPdfStructureWithRuntime } from './pdfCompressionCore'
import { optimizeEmbeddedPdfImages } from './pdfImageCompression'

const dependenciesPath = `${globalThis.process.cwd()}/node_modules`

/** 生成包含文字、两页不同尺寸、可点击链接及表单值的真实 PDF 样本。 */
async function fixture() {
  const doc = await PDFDocument.create()
  doc.setAuthor('UIED retained author')
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const first = doc.addPage([400, 300])
  first.drawText('UIED text remains searchable', { x: 30, y: 260, size: 18, font })
  doc.addPage([300, 400]).drawText('Second page retained', { x: 20, y: 330, size: 16, font })
  const field = doc.getForm().createTextField('userName')
  field.setText('Retained UIED value')
  field.addToPage(first, { x: 30, y: 150, width: 250, height: 28 })
  const link = doc.context.register(doc.context.obj({
    Type: 'Annot', Subtype: 'Link', Rect: [30, 70, 250, 100], Border: [0, 0, 0],
    A: { Type: 'Action', S: 'URI', URI: PDFString.of('https://uiedtool.com/') }
  }))
  first.node.addAnnot(link)
  return doc.save({ useObjectStreams: false })
}

/** 用真实 WASM 运行与浏览器一致的参数，确认当前依赖确实支持这些选项。 */
async function compress(bytes: Uint8Array) {
  const options = {
    locateFile: () => `${dependenciesPath}/@neslinesli93/qpdf-wasm/dist/qpdf.wasm`,
    print: () => undefined, printErr: () => undefined
  }
  const runtime = await createQpdf(options)
  return compressPdfStructureWithRuntime(runtime as typeof runtime & Parameters<typeof compressPdfStructureWithRuntime>[0], bytes)
}

describe('PDF 结构压缩真实 WASM 验证', () => {
  it('跨页面次序、表单、链接和对象流组合，压缩前后的阅读器语义完全一致', async () => {
    /** 独立阅读器只提取用户可见数据，忽略对象编号、流编码等压缩器允许改变的细节。 */
    async function snapshot(bytes: Uint8Array) {
      const reader = await pdfjs.getDocument({
        data: bytes.slice(), standardFontDataUrl: dependenciesPath + '/pdfjs-dist/standard_fonts/'
      }).promise
      try {
        const pages = []
        for (let i = 1; i <= reader.numPages; i++) {
          const page = await reader.getPage(i)
          const text = (await page.getTextContent()).items.map(item => 'str' in item ? item.str : '').join('')
          const notes = (await page.getAnnotations()).map(item => [item.subtype, item.url, item.fieldName, item.fieldValue, item.rect])
          pages.push({ text, notes, bounds: page.view, angle: page.rotate })
        }
        const { Author, Title } = (await reader.getMetadata()).info as Record<string, string>
        return { pages, Author, Title }
      } finally { await reader.destroy() }
    }
    for (let mask = 0; mask < 16; mask++) {
      const doc = await PDFDocument.create()
      doc.setAuthor('作者 ' + mask)
      doc.setTitle('结构保留 (' + mask + ')')
      const order = mask & 1 ? [3, 2, 1, 0] : [0, 1, 2, 3]
      for (const i of order) {
        const page = doc.addPage([300 + i * 20, 410 - i * 12])
        page.setRotation(degrees(i * 90))
        page.setCropBox(i, i + 2, 280 + i, 300 + i)
        page.drawText('page-' + i + '-' + mask, { x: 25, y: 245 })
        if (mask & 2) {
          const field = doc.getForm().createTextField('field_' + i)
          field.setText('value-' + i + '-' + mask)
          field.addToPage(page, { x: 15, y: 112, width: 132, height: 30 })
        }
        if (mask & 4) {
          page.node.addAnnot(doc.context.register(doc.context.obj({
            Type: 'Annot', Subtype: 'Link', Rect: [25, 40, 200, 60],
            A: { Type: 'Action', S: 'URI', URI: PDFString.of('https://example.invalid/' + i + '?mask=' + mask) }
          })))
        }
      }
      const bytes = await doc.save({ useObjectStreams: Boolean(mask & 8) })
      const before = await snapshot(bytes)
      expect(before.pages).toHaveLength(order.length)
      for (const [position, page] of before.pages.entries()) {
        expect(page.text).toContain('page-' + order[position] + '-' + mask)
        expect(page.notes).toHaveLength(Number(Boolean(mask & 2)) + Number(Boolean(mask & 4)))
      }
      expect(await snapshot(await compress(bytes)), '组合 ' + mask).toEqual(before)
    }
  }, 30000)

  it('压缩后两页文字、链接、表单、尺寸和作者信息仍可被独立阅读器读取', async () => {
    const source = await fixture()
    const result = await compress(source)
    expect(result.byteLength).toBeLessThan(source.byteLength)
    const task = pdfjs.getDocument({ data: result.slice(), standardFontDataUrl: `${dependenciesPath}/pdfjs-dist/standard_fonts/` })
    const reader = await task.promise
    try {
      expect(reader.numPages).toBe(2)
      const page = await reader.getPage(1)
      const content = await page.getTextContent()
      expect(content.items.map(item => 'str' in item ? item.str : '').join(' ')).toContain('UIED text remains searchable')
      const annotations = await page.getAnnotations()
      expect(annotations.some(annotation => annotation.url === 'https://uiedtool.com/')).toBe(true)
      const fields = await reader.getFieldObjects()
      expect(fields?.userName.some(field => (field as { value?: string }).value === 'Retained UIED value')).toBe(true)
      expect((await reader.getMetadata()).info).toMatchObject({ Author: 'UIED retained author' })
      expect(page.view).toEqual([0, 0, 400, 300])
      expect((await reader.getPage(2)).view).toEqual([0, 0, 300, 400])
      const parsed = await PDFDocument.load(result)
      expect(parsed.catalog.has(PDFName.of('AcroForm'))).toBe(true)
      expect(parsed.getForm().getTextField('userName').getText()).toBe('Retained UIED value')
    } finally { await reader.destroy() }
  }, 30000)

  it('损坏的 PDF 不会返回伪成功产物', async () => {
    await expect(compress(new TextEncoder().encode('not a valid PDF'))).rejects.toThrow('PDF 压缩失败')
  }, 30000)

  it('签名字典和 XFA 表单触发原文件保护', async () => {
    for (const protectedField of [
      { Type: 'DocTimeStamp', ByteRange: [0, 100, 200, 300], Contents: PDFString.of('placeholder') },
      { XFA: PDFString.of('dynamic form') }
    ]) {
      const doc = await PDFDocument.load(await fixture())
      const dictionary = doc.context.obj(protectedField)
      doc.catalog.set(PDFName.of('ProtectedFixture'), doc.context.register(dictionary))
      const source = await doc.save()
      for (const mode of ['balanced', 'structure'] as const) {
        const result = await optimizeEmbeddedPdfImages(source, mode)
        expect(result.notice).toBe('protected')
        expect(result.data).toBe(source)
        expect(result.images).toBe(0)
      }
    }
  })
})
