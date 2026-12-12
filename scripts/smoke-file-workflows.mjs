/**
 * @description 用真实下载验证 PDF 转图片、图片水印和视频抽帧。
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-11-25
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import JSZip from 'jszip'
import { PDFDocument, rgb } from 'pdf-lib'
import { chromium } from 'playwright'

const base = (process.env.UIED_FILE_SMOKE_BASE_URL || 'http://127.0.0.1:5179').replace(/\/$/, '')

/** 解包实际下载产物，校验每个条目为有效的 PNG 并返回尺寸。 */
async function inspectPngArchive(download) {
  const zip = await JSZip.loadAsync(await fs.readFile(await download.path()))
  return Promise.all(Object.values(zip.files).filter(item => !item.dir).map(async item => {
    const bytes = await item.async('nodebuffer')
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    return { name: item.name, width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), bytes }
  }))
}

/** 核验工具页在窄屏、平板和桌面保持单一主标题与无横向溢出。 */
async function checkLayout(page) {
  assert.equal(await page.locator('h1').count(), 1)
  for (const width of [320, 375, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${page.url()} @ ${width}`)
  }
}

/** 验证坏 PDF 后仍会产出后续文件，多页尺寸、重名与下载次数都匹配。 */
async function checkPdf(page) {
  await page.goto(`${base}/tools/pdf-to-images`, { waitUntil: 'networkidle' })
  const document = await PDFDocument.create()
  for (const [width, height] of [[200, 140], [140, 200]]) {
    document.addPage([width, height]).drawRectangle({ x: 8, y: 8, width: 20, height: 20, color: rgb(1, 0, 0) })
  }
  const file = { name: '样本.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await document.save()) }
  const bad = { name: '坏文档.pdf', mimeType: 'application/pdf', buffer: Buffer.from('invalid PDF') }
  const source = page.locator('input[type=file]')
  await source.setInputFiles([file, bad])
  await source.setInputFiles(file)
  await checkLayout(page)
  const downloads = []
  /** 收集整个批次的真实浏览器下载事件。 */
  const record = (download) => downloads.push(download)
  page.on('download', record)
  await page.getByRole('button', { name: '开始转换', exact: true }).click()
  await page.getByRole('status').filter({ hasText: /已下载 2 份.*坏文档/ }).waitFor()
  await page.waitForFunction(() => !document.querySelector('button[aria-label="选择 PDF 文件"]').disabled)
  page.off('download', record)
  assert.equal(downloads.length, 2)
  assert.equal(new Set(downloads.map(item => item.suggestedFilename())).size, 2)
  for (const download of downloads) {
    const pages = await inspectPngArchive(download)
    assert.deepEqual(pages.map(({ width, height }) => [width, height]), [[417, 292], [292, 417]])
  }
  console.log('PDF 转图片：连续加文件、坏文件隔离、多页 PNG 尺寸和重名下载通过')
}

/** 生成明确尺寸的纯色图片，便于验证水印颜色和格式转换。 */
async function pictureFixture(page, color = '#ffffff') {
  const bytes = await page.evaluate(fillColor => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 180, height: 124 })
    const context = canvas.getContext('2d')
    context.fillStyle = fillColor
    context.fillRect(0, 0, 180, 124)
    return canvas.toDataURL('image/png').split(',')[1]
  }, color)
  return { name: 'design.v1.png', mimeType: 'image/png', buffer: Buffer.from(bytes, 'base64') }
}

/** 验证原始图片坏一张照常出两张，实际画过水印，改参数后清除旧下载。 */
async function checkWatermark(page) {
  await page.goto(`${base}/tools/img-watermark`, { waitUntil: 'networkidle' })
  const png = await pictureFixture(page)
  const bad = { name: '坏图.png', mimeType: 'image/png', buffer: Buffer.from('invalid PNG') }
  await page.locator('input[type=file]').setInputFiles([png, bad, png])
  await page.getByPlaceholder('请输入水印文字').fill('QA')
  await checkLayout(page)
  await page.getByRole('button', { name: '添加水印', exact: true }).click()
  await page.getByRole('status').filter({ hasText: /成功 2 张.*坏图/ }).waitFor()
  const [download] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('button', { name: '打包下载', exact: true }).click()
  ])
  const entries = await inspectPngArchive(download)
  assert.equal(entries.length, 2)
  assert.equal(new Set(entries.map(item => item.name)).size, 2)
  for (const { bytes, width, height } of entries) {
    assert.deepEqual([width, height], [180, 124])
    const hasVisibleMark = await page.evaluate(async base64 => {
      const image = new Image()
      image.src = 'data:image/png;base64,' + base64
      await image.decode()
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
      const context = canvas.getContext('2d')
      context.drawImage(image, 0, 0)
      return context.getImageData(0, 0, canvas.width, canvas.height).data.some((value, index) => index % 4 !== 3 && value < 220)
    }, bytes.toString('base64'))
    assert.ok(hasVisibleMark, '图片中应有区别于纯白原图的水印像素')
  }
  await page.getByPlaceholder('请输入水印文字').fill('NEU')
  assert.equal(await page.getByRole('button', { name: '打包下载', exact: true }).isEnabled(), false)
  await page.getByText('图片水印', { exact: true }).click()
  const logoInput = page.locator('input[aria-label="选择水印图片"]')
  await logoInput.setInputFiles(bad)
  await page.getByRole('button', { name: '添加水印', exact: true }).click()
  await page.getByRole('status').filter({ hasText: '水印图片无法读取' }).waitFor()
  assert.equal(await page.getByRole('button', { name: '打包下载', exact: true }).isEnabled(), false)
  await logoInput.setInputFiles(await pictureFixture(page, '#d00000'))
  await page.getByRole('button', { name: '添加水印', exact: true }).click()
  await page.getByRole('status').filter({ hasText: /成功 2 张.*坏图/ }).waitFor()
  const redLogo = await page.evaluate(async () => {
    const image = document.querySelector('img[alt="watermarked_design.v1.png"]')
    await image.decode()
    const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
    const context = canvas.getContext('2d')
    context.drawImage(image, 0, 0)
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
    return pixels.some((value, index) => index % 4 === 0 && value - pixels[index + 1] >= 30)
  })
  assert.ok(redLogo, '重新选择有效水印图片后应画出红色水印')
  console.log('图片水印：坏图恢复、同名 PNG、文字与图片水印、旧结果失效通过')
}

/** 验证兼容转换页仍保存真实扩展名，预编码 PNG 直接打包且不丢同名项。 */
async function checkImageConversion(page) {
  await page.goto(`${base}/tools/image-to-webp`, { waitUntil: 'networkidle' })
  const picture = await pictureFixture(page)
  await page.locator('input[type=file]').setInputFiles([picture, picture])
  await checkLayout(page)
  await page.getByRole('button', { name: 'PNG', exact: true }).click()
  await page.getByRole('button', { name: '开始转换', exact: true }).click()
  await page.getByRole('button', { name: '下载全部', exact: true }).waitFor()
  await page.getByRole('button', { name: 'JPG', exact: true }).click()
  const [download] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('button', { name: '下载全部', exact: true }).click()
  ])
  const entries = await inspectPngArchive(download)
  assert.deepEqual(entries.map(item => item.name), ['converted_images/design.v1.png', 'converted_images/design.v1 (2).png'])
  assert.ok(entries.every(item => item.width === 180 && item.height === 124))
  console.log('图片格式转换兼容入口：切换格式后仍下载原 PNG 结果，两条同名条目完整')
}

/** 验证静音视频的单帧、批量、取消和 ZIP 实际交付。 */
async function checkVideo(page, folder) {
  const filename = path.join(folder, 'frames.mp4')
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24',
    '-t', '2', '-an', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', filename])
  await page.goto(`${base}/tools/video/frame`, { waitUntil: 'networkidle' })
  await page.locator('input[type=file]').setInputFiles(filename)
  await page.waitForFunction(() => document.querySelector('video')?.readyState >= 2)
  await checkLayout(page)
  await page.getByRole('button', { name: '截图当前帧' }).click()
  await page.getByRole('button', { name: '下载第 1 张截图', exact: true }).waitFor()
  const settings = page.getByRole('checkbox', { name: '显示智能抽帧设置' })
  if (!await settings.isChecked()) await settings.press('Space')
  await page.locator('input[type=number]').fill('3')
  await page.getByRole('button', { name: '开始提取' }).click()
  await page.getByRole('status').filter({ hasText: '已新增 3 张截图' }).waitFor()
  const [download] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('button', { name: '打包下载', exact: true }).click()
  ])
  const entries = await inspectPngArchive(download)
  assert.equal(entries.length, 4)
  assert.equal(new Set(entries.map(item => item.name)).size, 4)
  assert.ok(entries.every(item => item.width === 320 && item.height === 180))
  await page.evaluate(() => {
    document.addEventListener('seeked', event => event.stopImmediatePropagation(), { capture: true })
  })
  if (!await settings.isChecked()) await settings.press('Space')
  await page.locator('input[type=number]').fill('2')
  await page.getByRole('button', { name: '开始提取' }).click()
  await page.getByRole('button', { name: '取消抽帧' }).click()
  await page.getByRole('status').filter({ hasText: '已取消抽帧' }).waitFor()
  assert.equal(await page.getByRole('button', { name: /^下载第 [1-4] 张截图$/ }).count(), 4)
  if (!await settings.isChecked()) await settings.press('Space')
  await page.locator('input[type=number]').fill('4')
  await page.getByRole('button', { name: '开始提取' }).click()
  await page.getByRole('status').filter({ hasText: '视频定位或读取失败' }).waitFor({ timeout: 11000 })
  assert.ok(await page.getByRole('button', { name: '打包下载', exact: true }).isEnabled())
  console.log('视频抽帧：单帧、自动提取、四张有效 PNG、取消及定位超时恢复通过')
}

const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'uied-file-smoke-'))
const browser = await chromium.launch({ headless: true }).catch(() => chromium.launch({ channel: 'chrome', headless: true }))
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await checkPdf(page)
  await checkWatermark(page)
  await checkImageConversion(page)
  await checkVideo(page, folder)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await fs.rm(folder, { recursive: true, force: true })
}
