/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { degrees, PDFDocument, rgb } from 'pdf-lib'
import JSZip from 'jszip'
import { launchOfflineBrowser, openOfflinePage, serveBuild } from './lib/offline-browser.mjs'

/** 生成带非零裁剪原点的彩色页面。用颜色唯一标识文件和页码，不依赖同名文件的下载顺序。 */
async function makeDocument(seed, dpi, count = 4) {
  const pdf = await PDFDocument.create()
  const expected = []
  for (let index = 0; index < count; index++) {
    const w = 61 + seed * 11 + index * 2
    const h = 85 - index * 4
    const odd = index % 2
    const color = [40 + seed * 120, 30 + index * 60, 180 - index * 30]
    const page = pdf.addPage([w + 16, h + 20])
    page.setCropBox(7, 9, w, h)
    page.setRotation(degrees(index * 90))
    page.drawRectangle({ x: 7, y: 9, width: w, height: h, color: rgb(...color.map(value => value / 255)) })
    expected.push({
      width: Math.ceil((odd ? h : w) * dpi / 72), height: Math.ceil((odd ? w : h) * dpi / 72), color
    })
  }
  return {
    input: { name: '相同.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) },
    expected
  }
}

/** 解压真实下载文件，在浏览器解码 PNG，并从像素读取文件身份和页序。 */
async function readArchive(page, download) {
  assert.equal(await download.failure(), null)
  const zip = await JSZip.loadAsync(await readFile(await download.path()), { checkCRC32: true })
  const names = Object.keys(zip.files).filter(name => !zip.files[name].dir)
  assert.equal(names.length, 4)
  const result = []
  for (const [i, name] of names.entries()) {
    assert.ok(name.endsWith('_第' + (i + 1) + '页.png'), name)
    const data = await zip.file(name).async('base64')
    const item = await page.evaluate(async payload => {
      const img = new Image()
      img.src = 'data:image/png;base64,' + payload
      await img.decode()
      const ctx = document.createElement('canvas').getContext('2d')
      ctx.drawImage(img, -Math.floor(img.width / 2), -Math.floor(img.height / 2))
      return { width: img.width, height: img.height, color: [...ctx.getImageData(0, 0, 1, 1).data] }
    }, data)
    result.push(item)
  }
  return result
}

/** 在两份同名文档之间插入损坏文件，要求错误可见且每份有效文档只交付一个独立结果。 */
async function batch(browser, origin, width, dpi) {
  const page = await openOfflinePage(browser, origin, width)
  const errors = []
  const downloads = []
  page.on('pageerror', err => errors.push(err.message))
  page.on('download', file => downloads.push(file))
  page.setDefaultTimeout(10000)
  try {
    const docs = await Promise.all([0, 1].map(index => makeDocument(index, dpi)))
    const broken = { name: '损坏.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nbroken') }
    await page.goto(origin + '/tools/pdf-to-images', { waitUntil: 'domcontentloaded' })
    await page.locator('.pdf-workspace-panel input[type="file"]').setInputFiles([docs[0].input, broken, docs[1].input])
    await page.getByRole('button', { name: new RegExp(dpi + 'dpi') }).click()
    const ready = page.waitForEvent('download', { predicate: () => downloads.length >= 2 })
    await page.getByRole('button', { name: '开始转换', exact: true }).click()
    await Promise.all([ready, page.getByText(/已下载 2 份。处理失败：损坏\.pdf/).waitFor()])
    assert.equal(downloads.length, 2)
    const seen = new Set()
    for (const download of downloads) {
      const name = download.suggestedFilename()
      assert.match(name, /^相同( \(2\))?_转换结果\.zip$/)
      assert.ok(!seen.has(name))
      seen.add(name)
      const expected = docs[name.includes('(2)') ? 1 : 0].expected
      const items = await readArchive(page, download)
      for (const [i, item] of items.entries()) {
        const target = expected[i]
        assert.deepEqual([item.width, item.height], [target.width, target.height], name + ' 第' + (i + 1) + '页')
        assert.equal(item.color[3], 255)
        assert.ok(target.color.every((v, c) => Math.abs(v - item.color[c]) <= 2), JSON.stringify({ target, item }))
      }
    }
    assert.deepEqual(errors, [])
    console.log(width, dpi, '每批 2 份同名 PDF，8 张 PNG，1 份损坏输入，验证通过')
  } finally { await page.close() }
}

/** 从原始页面和交付件中读取尺寸、裁剪框、方向与内容流，防止空白页或错页仅靠页数蒙混过关。 */
async function signatures(bytes) {
  const pdf = await PDFDocument.load(bytes)
  return pdf.getPages().map(sheet => {
    const contents = sheet.node.Contents()
    const streams = contents.asArray ? contents.asArray() : [contents]
    return {
      size: sheet.getSize(), crop: sheet.getCropBox(), rotation: sheet.getRotation().angle,
      content: streams.map(ref => Buffer.from(pdf.context.lookup(ref).getContents()).toString('hex'))
    }
  })
}

/** 点击导出后直接验证下载的 PDF 或归档中的各文档，期望值以源页编号数组分组。 */
async function verifyExport(page, action, source, groups) {
  const [file] = await Promise.all([
    page.waitForEvent('download').catch(error => {
      throw new Error(action + ' 未收到下载事件，预期页组 ' + JSON.stringify(groups), { cause: error })
    }),
    page.getByRole('button', { name: action, exact: true }).click()
  ])
  assert.equal(await file.failure(), null)
  const bytes = await readFile(await file.path())
  let docs = [bytes]
  if (groups.length > 1) {
    const archive = await JSZip.loadAsync(bytes, { checkCRC32: true })
    docs = await Promise.all(Object.values(archive.files).filter(entry => !entry.dir).map(entry => entry.async('uint8array')))
  }
  assert.deepEqual(await Promise.all(docs.map(signatures)), groups.map(ids => ids.map(id => source[id - 1])), action + JSON.stringify(groups))
}

/** 枚举三页的全部排列和两段连续范围的所有有序组合，比较单文档提取和分组拆分的不同语义。 */
async function editPages(browser, origin) {
  const page = await openOfflinePage(browser, origin, 1440)
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  page.setDefaultTimeout(12000)
  try {
    const { input } = await makeDocument(0, 150, 3)
    const source = await signatures(input.buffer)
    assert.equal(new Set(source.map(sheet => sheet.content.join(''))).size, 3)
    await page.goto(origin + '/tools/pdf-rotate', { waitUntil: 'domcontentloaded' })
    await page.locator('input[type=file]').setInputFiles(input)
    const cards = page.locator('[data-source-page]')
    await cards.nth(2).waitFor()
    await cards.nth(2).getByTitle('顺时针旋转', { exact: true }).click()
    const rotated = source.map((sheet, i) => i === 2 ? { ...sheet, rotation: 270 } : sheet)
    const order = [1, 2, 3]
    const seen = new Set()
    for (const index of [0, 2, 2, 1, 2, 2]) {
      if (index) {
        const from = page.locator('[data-source-page="' + order[index] + '"]')
        const to = page.locator('[data-source-page="' + order[0] + '"]')
        await from.dragTo(to, { sourcePosition: { x: 40, y: 60 }, targetPosition: { x: 15, y: 15 } })
        order.unshift(...order.splice(index, 1))
        await page.waitForFunction(() => [...document.querySelectorAll('[data-source-page]')].every(el => !el.style.transition))
        assert.deepEqual(await cards.evaluateAll(items => items.map(item => Number(item.dataset.sourcePage))), order, '拖动后的预览顺序')
      }
      seen.add(order.join())
      await verifyExport(page, '保存并下载', rotated, [order])
    }
    assert.equal(seen.size, 6)
    console.log('三页 PDF 的 6 种排列逐一导出，页序、旋转和内容流验证通过')

    await page.goto(origin + '/tools/pdf-split', { waitUntil: 'domcontentloaded' })
    await page.locator('input[type=file]').setInputFiles(input)
    const range = page.getByRole('textbox', { name: 'PDF 页面范围' })
    const action = '开始拆分/提取'
    const ranges = [[1], [2], [3], [1, 2], [2, 3], [1, 2, 3]]
    for (const split of [false, true]) {
      await page.getByRole('radio', { name: split ? '按范围拆分为多个PDF' : '提取为单个PDF' }).check()
      for (const first of ranges) for (const second of ranges) {
        const groups = [first, second]
        await range.fill(groups.map(ids => ids.length === 1 ? String(ids[0]) : ids[0] + '-' + ids.at(-1)).join(split ? '，' : ', '))
        const union = [1, 2, 3].filter(id => first.includes(id) || second.includes(id))
        await verifyExport(page, action, source, split ? groups : [union])
        // 自动化点击曾在一秒内触发 15 次下载。限制连续发起的下载频率，每个样本仍单独校验原始产物。
        await delay(200)
      }
    }
    await range.fill('1-3')
    await verifyExport(page, action, source, [[1, 2, 3]])
    await page.getByRole('radio', { name: '每一页单独拆分' }).check()
    await verifyExport(page, action, source, [[1], [2], [3]])
    assert.deepEqual(errors, [])
    console.log('36 对区间 × 两种模式、单段拆分和逐页拆分共 74 份结果验证通过')
  } finally { await page.close() }
}

const browser = await launchOfflineBrowser()
let server
try {
  server = await serveBuild(resolve(process.argv[2] || 'dist'))
  await editPages(browser, server.origin)
  for (const width of [320, 375, 768, 1440]) {
    for (const dpi of [150, 300]) await batch(browser, server.origin, width, dpi)
  }
} finally {
  await browser.close()
  server?.close()
}
