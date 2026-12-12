/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { firefox } from 'playwright'
import { launchOfflineBrowser, openOfflinePage, serveBuild } from './lib/offline-browser.mjs'

const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD+UAAAAASUVORK5CYII=', 'base64')

/** 在每种宽度检查同一组操作按钮不裁字、不重叠、未滑出可视区域。 */
async function checkControls(buttons, size) {
  const rects = await buttons.evaluateAll(nodes => nodes.map(button => {
    const { left, right, top, bottom } = button.getBoundingClientRect()
    return { left, right, top, bottom, label: button.textContent.trim(), clipped: button.scrollWidth > button.clientWidth + 1 }
  }))
  assert.equal(rects.length, size)
  const width = buttons.page().viewportSize().width
  for (const [i, a] of rects.entries()) {
    assert.ok(a.left >= -1 && a.right <= width + 1 && a.bottom > a.top && !a.clipped, JSON.stringify(a))
    for (const b of rects.slice(i + 1)) {
      assert.ok(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top, a.label + '/' + b.label)
    }
  }
}

/** 验证每个目录链接恰好指向一个同版本正文，搜索不能改变该版本原有锚点。 */
async function changelog(page) {
  await page.getByRole('button', { name: '全部版本' }).click()
  const entries = await page.locator('.changelog-toc__list a').evaluateAll(links => links.map(link => [
    link.hash.slice(1), link.querySelector('span').textContent.trim()
  ]))
  const articles = await page.locator('article.release-card').evaluateAll(nodes => nodes.map(node => [
    node.id, node.querySelector('.release-version__number').textContent.trim()
  ]))
  assert.ok(entries.length > 12)
  assert.equal(new Set(entries.map(([id]) => id)).size, entries.length)
  assert.deepEqual(articles, entries)
  const search = page.locator('.changelog-search input')
  for (const [id, title] of [entries[0], entries[Math.floor(entries.length / 2)], entries.at(-1)]) {
    await search.fill(title.replace(/^v/i, ''))
    await page.locator('article[id="' + id + '"]').waitFor({ state: 'attached' })
  }
  await search.fill('')
  await page.getByRole('button', { name: '最近更新' }).click()
  assert.equal(await page.locator('article.release-card').count(), 12)
}

/** 检查不同长度文本的 URL 往返转换和换行后的按钮排布。 */
async function urlCodec(page) {
  const encode = page.getByRole('button', { name: 'URL编码', exact: true })
  const decode = page.getByRole('button', { name: 'URL解码', exact: true })
  await encode.waitFor()
  await checkControls(encode.locator('..').locator('button'), 4)
  const fields = page.locator('.uied-tool-view textarea')
  for (const text of ['a?b=c&d', '中文 +% #\n🙂', 'x'.repeat(256)]) {
    await fields.first().fill(text)
    await encode.click()
    const encoded = await fields.nth(1).inputValue()
    assert.equal(encoded, encodeURIComponent(text))
    await fields.first().fill(encoded)
    await decode.click()
    assert.equal(await fields.nth(1).inputValue(), text)
  }
}

/** 只读取生产包内的头像素材，实际解码背景、标题和按顺序循环的全部装饰。 */
async function avatar(page) {
  const title = page.getByAltText('迎国庆换新颜')
  await title.evaluate(img => img.decode())
  const frame = page.locator('img[alt^="框架 "]')
  const container = frame.locator('xpath=ancestor::div[count(./button)=2][1]')
  const next = container.locator('button').last()
  const total = Number((await container.innerText()).split('/').at(-1).trim())
  assert.ok(total >= 1 && total <= 100)
  const sources = new Set()
  for (let i = 0; i < total; i++) {
    assert.equal(await frame.getAttribute('alt'), '框架 ' + (i + 1))
    const url = await frame.evaluate(async img => { await img.decode(); return img.currentSrc })
    assert.ok(url.startsWith(locationOrigin(page) + '/') || url.startsWith('data:image/'))
    sources.add(url)
    await next.click()
  }
  assert.equal(sources.size, total)
  assert.equal(await frame.getAttribute('alt'), '框架 1')
  await page.locator('.bg-cover[style*="background-image"]').first().evaluate(async node => {
    const img = new Image()
    img.src = getComputedStyle(node).backgroundImage.slice(5, -2)
    await img.decode()
  })
}

/** 读取当前测试页来源，供静态资源同源校验。 */
function locationOrigin(page) { return new URL(page.url()).origin }

/** 模拟上游失败、损坏的图片和恢复；验证不可用状态、下载按钮和保留上次成功结果。 */
async function wallpaper(page, open) {
  const url = 'https://fixture.invalid/wallpaper.png'
  const cases = [{ code: [200], url }, { code: 200, url: url + '?bad' }, { code: '200', url }, { code: 500, url: 'other' }]
  let calls = 0
  await page.route('https://www.wudada.online/Api/ScTp', route => route.fulfill({
    json: cases[calls++], headers: { 'access-control-allow-origin': '*' }
  }))
  await page.route(url + '**', route => route.fulfill({
    contentType: 'image/png', headers: { 'access-control-allow-origin': '*' },
    body: route.request().url() === url ? pixel : 'broken'
  }))
  await open()
  const refresh = page.getByRole('button', { name: '换一张' })
  const save = page.getByRole('button', { name: '下载壁纸' })
  await page.getByText('获取壁纸失败，请点击换一张', { exact: true }).first().waitFor()
  assert.ok(await save.isDisabled())
  await checkControls(refresh.locator('..').locator('button'), 2)
  await refresh.click()
  await page.getByText('这张壁纸暂时无法加载，请点击换一张').waitFor()
  assert.ok(await save.isDisabled())
  await refresh.click()
  const image = page.locator('.wallpaper-display img')
  await image.evaluate(img => img.decode())
  assert.ok(await save.isEnabled())
  await refresh.click()
  await page.getByText('获取壁纸失败，请点击换一张', { exact: true }).first().waitFor()
  assert.equal(await image.getAttribute('src'), url)
  const [download] = await Promise.all([page.waitForEvent('download'), save.click()])
  assert.match(download.suggestedFilename(), /\.png$/)
  assert.equal(await download.failure(), null)
  assert.equal(calls, cases.length)
}

/** 逐张核对工具箱标题字号和卡片边界，用计算值检查系统明暗偏好切换后主题变量与状态色。 */
async function toolbox(page) {
  const cards = page.locator('.ai-home-container .tool-card')
  await cards.first().waitFor()
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme })
    const metrics = await cards.evaluateAll(elements => {
      const probe = document.createElement('span')
      document.body.append(probe)
      const colors = ['uied-color-primary', 'el-color-primary', 'uied-color-primary-hover', 'el-color-primary-dark-2',
        'uied-color-success', 'uied-color-danger'].map(token => {
        probe.style.color = 'var(--' + token + ')'
        return getComputedStyle(probe).color
      })
      probe.remove()
      const sizes = elements.map(card => {
        const title = card.querySelector('.tool-card__title')
        const { left, right, width } = card.getBoundingClientRect()
        const rect = title.getBoundingClientRect()
        return {
          width, font: parseFloat(getComputedStyle(title).fontSize),
          inside: left >= -1 && right <= innerWidth + 1 && rect.left >= left && rect.right <= right + 1 && rect.height > 0
        }
      })
      return { root: parseFloat(getComputedStyle(document.documentElement).fontSize), sizes, colors }
    })
    assert.equal(metrics.root, 16)
    assert.deepEqual(metrics.colors.slice(0, 4), ['rgb(108, 84, 255)', 'rgb(108, 84, 255)', 'rgb(88, 66, 204)', 'rgb(88, 66, 204)'])
    assert.equal(new Set(metrics.colors).size, 4)
    assert.ok(metrics.sizes.length >= 4)
    for (const card of metrics.sizes) {
      assert.ok(card.font >= 15 && card.inside, JSON.stringify(card))
      if (page.viewportSize().width === 375) assert.ok(card.width >= 280)
    }
  }
}

/** 用计算后的图层检查棋盘背景，不依赖外部图片或被删除的图标。 */
async function checker(layer) {
  await layer.waitFor()
  const background = await layer.evaluate(node => getComputedStyle(node).backgroundImage)
  assert.ok((background.match(/linear-gradient\(/g) || []).length >= 2, background)
  assert.doesNotMatch(background, /url\(/i)
}

/** 上传真实 GIF，验证透明背景、参数弹层、键盘调节和画质保护模式复位。 */
async function gif(page) {
  const buffer = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')
  await page.locator('input[accept="image/gif"]').setInputFiles({ name: 'transparent.gif', mimeType: 'image/gif', buffer })
  const original = page.locator('.gif-preview-original')
  await original.locator('img').first().evaluate(node => node.decode())
  await checker(original.locator('.gif-mobile-preview-canvas > div[style*="gradient"]'))
  const toggle = page.locator('.gif-settings-toggle')
  if (await toggle.isVisible()) await toggle.click()
  const panel = page.locator('#gif-settings-controls')
  await panel.locator('.cursor-help').first().hover()
  await page.getByText('缩小尺寸能显著减少文件体积', { exact: true }).first().waitFor()
  await panel.getByRole('button', { name: /平衡/ }).click()
  const colors = panel.locator('.el-select').first()
  await colors.getByText('128 色', { exact: true }).click()
  await page.getByRole('option', { name: '64 色', exact: true }).click()
  await colors.getByText('64 色', { exact: true }).waitFor()
  const rate = panel.getByRole('slider').nth(1)
  await rate.press('ArrowRight')
  await panel.getByText('1/2 帧', { exact: true }).waitFor()
  await panel.getByRole('button', { name: /画质优先/ }).click()
  await panel.getByText('保留全帧', { exact: true }).waitFor()
  assert.equal(await rate.getAttribute('aria-valuenow'), '1')
  await colors.getByText('256 色（颜色优先）', { exact: true }).waitFor()
}

/** 拦截抠图服务，实际上传、解码、用键盘移动分界并清空，验证原图和结果同步切换。 */
async function matting(page, open) {
  let submitted = 0
  await page.route('**/api/matting/matting', route => {
    submitted++
    assert.equal(route.request().method(), 'POST')
    return route.fulfill({ body: pixel, contentType: 'image/png' })
  })
  await open()
  const hub = page.locator('.matting-hub')
  await hub.locator('input[type="file"]').setInputFiles({ name: 'pixel.png', mimeType: 'image/png', buffer: pixel })
  await hub.getByRole('button', { name: /^开始/ }).click()
  await hub.getByAltText('抠图后图片').evaluate(node => node.decode())
  await checker(hub.locator('.checker-bg'))
  const slider = hub.getByRole('slider')
  assert.equal(await slider.inputValue(), '50')
  for (const [key, position] of [['Home', 0], ['ArrowRight', 1], ['End', 100], ['ArrowLeft', 99]]) {
    await slider.press(key)
    assert.equal(await slider.inputValue(), String(position))
    assert.equal(await hub.locator('.compare-line').evaluate(node => node.style.left), position + '%')
  }
  await hub.getByRole('button', { name: '清空', exact: true }).click()
  assert.equal(await hub.locator('.compare-image').count(), 0)
  assert.equal(submitted, 1)
}

/** 按品牌配置重载首页，检查内联图、文件图及默认图，登录入口只能打开一个弹窗且不跳页。 */
async function brand(page, open) {
  const svg = '<svg viewBox="0 0 4 4" xmlns="http://www.w3.org/2000/svg"><circle r="2" cx="2" cy="2"/></svg>'
  const root = page.locator('.logo-wrapper:visible').first()
  let logo = ''
  await page.route('**/api/common/index/config**', route => route.fulfill({
    json: { code: 200, data: { loginEnabled: true, toolsToolRankingEnabled: false, toolsSidebarBrandLogo: logo } }
  }))
  // 开启请求拦截时 Playwright 会直接中止以 /favicon.ico 结尾的请求，查询参数让它按正文图片处理。
  for (const [value, selector] of [['', 'svg.logo-svg'], ['/favicon.ico?brand', 'img.logo-image'],
    ['/icons/sidebar/default.svg', 'img.logo-image'],
    [svg, '.logo-inline-svg svg'], [encodeURIComponent(svg), '.logo-inline-svg svg']]) {
    logo = value
    await open()
    const account = page.locator('.header-link-item[href="/user/login"]:visible')
    await account.waitFor()
    await root.locator(selector).waitFor()
    if (selector.startsWith('img')) await root.locator(selector).evaluate(img => img.decode())
    const url = page.url()
    await account.click()
    const dialog = page.locator('.frontend-login-dialog:visible')
    await dialog.getByText('登录用户中心', { exact: true }).waitFor()
    await dialog.locator('.login-dialog-cancel').click()
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(page.url(), url)
  }
}

/** 对两种语言逐次进入和退出全屏，输入框要留在全屏容器内并可接受键盘录入。 */
async function typing(page) {
  const container = page.locator('.typing-rain-container')
  await container.getByRole('button', { name: /开始游戏|Start Game/i }).click()
  const input = container.locator('input[type="text"]')
  for (const fullscreen of [true, false]) {
    await container.getByTitle('全屏模式').click()
    await page.waitForFunction(expected => Boolean(document.fullscreenElement) === expected, fullscreen)
    assert.ok(await input.evaluate(node => !document.fullscreenElement || document.fullscreenElement.contains(node)))
    await input.fill('x')
    assert.equal(await input.inputValue(), 'x')
    await input.fill('')
  }
}

// Mac 上无头 Chrome 可能拒绝全屏权限，可显式指定本地 Playwright Firefox，仍要求真实全屏事件。
const browser = process.env.UIED_FIREFOX_BIN
  ? await firefox.launch({ headless: true, executablePath: process.env.UIED_FIREFOX_BIN })
  : await launchOfflineBrowser()
let server
let tested = 0
const failures = []
try {
  server = await serveBuild(resolve(process.argv[2] || 'dist'))
  const scenarios = [['/', brand], ['/tools/ai/toolbox', toolbox], ['/tools/gif-compress', gif], ['/tools/ai/matting-hub', matting],
    ['/changelog', changelog], ['/tools/urlencode', urlCodec], ['/tools/avatar/national-day', avatar],
    ['/tools/wallpaper/anime', wallpaper], ['/tools/games/typing-rain-cn', typing], ['/tools/games/typing-rain-en', typing]]
  for (const [path, check] of scenarios) {
    if (process.argv.length > 3 && !process.argv.slice(3).includes(path)) continue
    for (const width of [typing, brand].includes(check) ? [1440] : [320, 375, 768, 1440]) {
      const page = await openOfflinePage(browser, server.origin, width)
      page.setDefaultTimeout(5500)
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      /** 允许测试先安装离线响应，再进入对应页面。 */
      const open = () => page.goto(server.origin + path, { waitUntil: 'domcontentloaded' })
      try {
        if (![wallpaper, brand, matting].includes(check)) await open()
        await check(page, open)
        assert.deepEqual(errors, [])
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
        assert.ok(overflow <= 1, '页面水平溢出 ' + overflow + 'px')
        tested++
      } catch (error) {
        failures.push({ path, width, error: error.message.slice(0, 220) })
        console.error(JSON.stringify(failures.at(-1)))
      } finally { await page.close() }
    }
  }
  console.log(JSON.stringify({ passed: tested, failed: failures.length }))
  if (failures.length || !tested) process.exitCode = 1
} finally {
  await browser.close()
  server?.close()
}
