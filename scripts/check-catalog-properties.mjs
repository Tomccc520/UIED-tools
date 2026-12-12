/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { launchOfflineBrowser, openOfflinePage, serveBuild } from './lib/offline-browser.mjs'

const paths = ['json', 'unicode', 'urlencode', 'number-to-chinese', 'img-cut', 'image-joiner',
  'gif-compress', 'pdf-to-images', 'image-compress']

/** 构造同分、等长的搜索候选和可改名的 AI 分组，带入与本站备案不同的旧配置。 */
function config(count, title, records) {
  const list = paths.slice(0, count).map((slug, i) => ({ id: i + 1, title: '测试目录' + i, url: '/tools/' + slug }))
  const ai = { title: '图片助手', url: '/tools/ai/matting-hub?source=category', id: 100 }
  return {
    loginEnabled: false, toolsToolRankingEnabled: false,
    toolsHotTools: [list[0], list[0], list.at(-1)].map(tool => ({ link: tool.url, title: '重复推荐' })),
    toolsCategoryTree: [
      { id: 1, title: '基础工具', list: [{ id: 11, title: '常用', list }] },
      { id: 2, title, list: [{ id: 12, title: '独立分组', list: [ai] }] }
    ],
    copyright: [{ name: '其他站点备案', link: 'https://legacy.invalid/' }],
    toolsFooterRecordLinks: records
  }
}

/** 交叉检查当前窗口导航、键盘回绕、候选截断及鼠标选择，预期地址由夹具独立给出。 */
async function search(page, origin, size) {
  const limit = Math.min(size, 8)
  const cases = [
    { keys: [], target: 0 },
    { keys: ['ArrowUp'], target: limit - 1 },
    { keys: ['ArrowDown', 'ArrowDown'], target: 1 % limit },
    { keys: Array(limit + 1).fill('ArrowDown'), target: 0 },
    { click: true, target: Math.floor(limit / 2) }
  ]
  for (const { keys, click, target } of cases) {
    await page.goto(origin, { waitUntil: 'domcontentloaded' })
    await page.getByRole('button', { name: '搜索工具' }).click()
    const input = page.locator('.search-input input')
    await input.fill('测试目录')
    const hits = page.locator('.instant-result-item')
    await hits.first().waitFor()
    assert.deepEqual(await hits.locator('strong').allTextContents(), Array.from({ length: limit }, (_, i) => '测试目录' + i))
    if (click) await hits.nth(target).click()
    else {
      for (const key of keys) await input.press(key)
      if (keys.length) assert.equal(await hits.nth(target).getAttribute('aria-selected'), 'true')
      await input.press('Enter')
    }
    await page.waitForURL(origin + '/tools/' + paths[target])
    await page.locator('.search-panel').waitFor({ state: 'detached' })
  }
}

/** 不依赖随机排列，核对桌面和移动筛选的集合、数量上限、去重，以及换一批后仍然满足的约束。 */
async function recommendations(page, origin, size, title) {
  await page.goto(origin + '/tools/random-tools', { waitUntil: 'domcontentloaded' })
  const grid = page.locator('.random-tools-page__card')
  await grid.first().waitFor()
  const basic = Array.from({ length: size }, (_, i) => '测试目录' + i)
  const hot = [...new Set([basic[0], basic.at(-1)])]
  const groups = [['基础工具', basic], [title, ['图片助手']], ['热门工具', hot], ['全部分类', [...basic, '图片助手']]]
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 900 })
    for (const [label, pool] of groups) {
      if (width === 320) await page.locator('.random-tools-page__mobile-filter select').selectOption({ label })
      else await page.getByRole('navigation', { name: '随机工具分类' }).getByRole('button', { name: label, exact: true }).click()
      for (const refresh of [false, true]) {
        if (refresh) await page.getByRole('button', { name: '换一批推荐' }).press('Enter')
        const names = await grid.evaluateAll(cards => cards.map(card => card.getAttribute('aria-label').replace(/^在新窗口打开/, '')))
        const state = JSON.stringify({ width, label, refresh, names, pool })
        assert.equal(names.length, Math.min(8, pool.length), state)
        assert.equal(new Set(names).size, names.length, state)
        assert.ok(names.every(name => pool.includes(name)), state)
      }
    }
  }
}

/** 首次加载新配置后，分类改名不能令工具箱变空，备案区只读取本站有效项目或内置默认值。 */
async function check(browser, origin, size, title, records) {
  const page = await openOfflinePage(browser, origin)
  page.setDefaultTimeout(6500)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('popup', popup => { errors.push('不应新开标签'); void popup.close() })
  await page.route('**/api/common/index/config**', route => route.fulfill({ json: { code: 200, data: config(size, title, records) } }))
  try {
    await page.goto(origin + '/tools/ai/toolbox', { waitUntil: 'domcontentloaded' })
    await page.locator('#ai-groups .tool-card__title').filter({ hasText: /^图片助手$/ }).first().waitFor()
    const area = page.locator('[itemprop="copyrightNotice"] + div a')
    await area.first().waitFor({ state: 'attached' })
    const links = await area.evaluateAll(nodes => nodes.map(node => [node.textContent.trim(), node.getAttribute('href')]))
    assert.ok(links.every(([name, url]) => name !== '其他站点备案' && !url.includes('legacy.invalid')))
    if (records?.length) assert.deepEqual(links, records.map(record => [record.name, record.link]))
    else assert.ok(links.some(([, url]) => url.includes('beian.miit.gov.cn')))
    await search(page, origin, size)
    await recommendations(page, origin, size, title)
    assert.deepEqual(errors, [])
    console.log(size, title, '备案、目录、五组搜索与十六组推荐交互通过')
  } finally { await page.close() }
}

/** 在已挂载的工具页加入可计数按钮，延迟模拟消费响应，验证连续点击不会提前执行或重复提交。 */
async function checkGuard(browser, origin) {
  const page = await openOfflinePage(browser, origin)
  const errors = []
  const calls = []
  page.on('pageerror', err => errors.push(err.message))
  page.setDefaultTimeout(8000)
  try {
    await page.goto(origin + '/tools/urlencode', { waitUntil: 'networkidle' })
    await page.route(origin + '/api/common/index/config**', route => route.fulfill({
      json: { code: 200, data: { loginEnabled: true, toolsToolRankingEnabled: false,
        loginToolConsumeRules: [{ toolKey: 'urlencode', status: 1, needLogin: true, consumePoints: 1 }] } }
    }))
    await page.evaluate(() => {
      localStorage.setItem('uiedtool.frontend.user.token', 'offline-fixture')
      const button = document.createElement('button')
      button.id = 'qa-action'
      button.dataset.runs = '0'
      button.style.cssText = 'position:fixed;top:80px;left:5px;z-index:99999;background:white'
      button.innerHTML = '<span>下载结果</span><svg width="32" height="32"><path d="M0 0H32V32H0Z"/></svg>'
      button.addEventListener('click', () => { button.dataset.runs = String(Number(button.dataset.runs) + 1) })
      document.body.append(button)
    })
    const endpoint = origin + '/api/common/frontend-user/points/consume'
    const button = page.locator('#qa-action')
    let completed = 0
    for (const target of ['span', 'path', '键盘']) for (const allow of [false, true]) {
      const pending = Promise.withResolvers()
      const msg = '模拟拒绝' + target
      await page.route(endpoint, async route => {
        calls.push(route.request().postDataJSON())
        await pending.promise
        return route.fulfill({ json: allow
          ? { code: 200, data: { consumePoints: 1, remainPoints: 4, profile: { uid: '307' } } }
          : { code: 500, msg } })
      })
      const before = calls.length
      try {
        const ready = page.waitForRequest(endpoint)
        for (let i = 0; i < 3; i++) {
          if (target === '键盘') await button.press('Enter')
          else await button.locator(target).click()
        }
        await ready
        assert.equal(await button.getAttribute('data-runs'), String(completed))
      } finally { pending.resolve() }
      if (allow) {
        completed++
        await page.locator('#qa-action[data-runs="' + completed + '"]').waitFor()
      } else await page.getByText(msg, { exact: true }).first().waitFor()
      assert.equal(calls.length - before, 1)
      assert.equal(calls.at(-1).action, 'download')
      assert.equal(calls.at(-1).toolKey, 'urlencode')
      assert.equal(await button.getAttribute('data-runs'), String(completed))
      await page.unroute(endpoint)
    }
    assert.deepEqual(errors, [])
    console.log('文字、图标与键盘共 18 次操作，仅 6 次模拟请求与 3 次已授权回调')
  } finally { await page.close() }
}

/** 穷举两种支付渠道的配置与顺序，拦截所有请求，确认未配置时的禁用和选中后提交的渠道。 */
async function checkChannels(browser, origin) {
  const page = await openOfflinePage(browser, origin)
  const writes = []
  const errors = []
  const products = [
    ['立即开通', 'member_plan', 'plan'],
    ['立即购买', 'points_pack', 'pack']
  ]
  let paymentChannels = []
  page.on('pageerror', err => errors.push(err.message))
  page.setDefaultTimeout(9000)
  try {
    await page.addInitScript(() => localStorage.setItem('uiedtool.frontend.user.token', 'offline-fixture'))
    await page.route(origin + '/api/common/index/config**', route => route.fulfill({
      json: { code: 200, data: { loginEnabled: true, toolsToolRankingEnabled: false } }
    }))
    await page.route(origin + '/api/common/frontend-user/**', route => {
      const request = route.request()
      const endpoint = new URL(request.url()).pathname.split('/frontend-user/')[1]
      if (request.method() === 'POST') writes.push({ endpoint, body: request.postDataJSON() })
      const data = {
        profile: { uid: '307', nickname: '测试用户' },
        products: {
          memberEnabled: true, paymentChannels,
          memberPlans: [{ code: 'plan', name: '样本套餐', price: 1, memberDays: 1 }],
          pointsPacks: [{ code: 'pack', name: '样本积分', price: 1, points: 1 }]
        },
        purchase: { order: { orderSn: 'offline', status: 1 } }
      }[endpoint] || { lists: [], count: 0 }
      return route.fulfill({ json: { code: 200, data } })
    })
    for (const codes of [['wxpay', 'alipay'], ['alipay', 'wxpay']]) for (let mask = 0; mask < 4; mask++) {
      paymentChannels = codes.map((code, index) => ({
        code, name: '测试渠道' + code, description: '已选择' + code, configured: Boolean(mask & (1 << index))
      }))
      const allowed = codes.filter((_, index) => mask & (1 << index))
      writes.length = 0
      await page.goto(origin + '/user/center', { waitUntil: 'domcontentloaded' })
      await page.getByText('样本套餐', { exact: true }).waitFor()
      const panel = page.locator('.pay-channel-panel')
      assert.deepEqual(await panel.getByRole('radio').evaluateAll(nodes => nodes.map(node => node.value)), allowed)
      assert.equal(await panel.getByText(/当前没有可用支付渠道/).isVisible(), allowed.length === 0)
      assert.equal((await panel.locator('.pay-channel-tip').innerText()).trim(), allowed.length ? '已选择' + allowed[0] : '请选择支付渠道')
      const expected = []
      for (const [text, productType, productCode] of products) {
        const button = page.getByRole('button', { name: text, exact: true })
        assert.equal(await button.isDisabled(), !allowed.length)
        if (!allowed.length) continue
        const payChannel = productCode === 'pack' ? allowed.at(-1) : allowed[0]
        await panel.getByText('测试渠道' + payChannel, { exact: true }).click()
        await Promise.all([
          page.waitForResponse(origin + '/api/common/frontend-user/purchase'),
          button.click()
        ])
        await page.locator('.product-actions .is-loading').first().waitFor({ state: 'hidden' })
        expected.push({ endpoint: 'purchase', body: { productType, productCode, payChannel } })
        assert.deepEqual(writes, expected)
      }
      assert.deepEqual(writes, expected)
    }
    assert.deepEqual(errors, [])
    console.log('两种渠道顺序 × 四种配置，会员与积分包的禁用、默认选中及离线提交验证通过')
  } finally { await page.close() }
}

const browser = await launchOfflineBrowser()
let server
try {
  server = await serveBuild(resolve(process.argv[2] || 'dist'))
  await checkChannels(browser, server.origin)
  await checkGuard(browser, server.origin)
  const records = ['第一条', '第二条'].map((name, i) => ({ name, link: 'https://example.invalid/' + i }))
  for (const variant of [[1, 'AI工具箱', undefined], [3, '创作空间', []], [8, '新名称', records.slice(0, 1)], [9, 'Studio', records]]) {
    await check(browser, server.origin, ...variant)
  }
} finally {
  await browser.close()
  server?.close()
}
