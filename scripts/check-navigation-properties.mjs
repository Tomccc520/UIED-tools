/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { firefox } from 'playwright'
import { transformWithEsbuild } from 'vite'
import { launchOfflineBrowser } from './lib/offline-browser.mjs'

const file = new URL('../src/services/paymentNavigation.ts', import.meta.url)
const { code } = await transformWithEsbuild(readFileSync(file, 'utf8'), file.pathname, {
  format: 'iife', globalName: 'navigationTest', target: 'es2020'
})
const browser = process.env.UIED_FIREFOX_BIN
  ? await firefox.launch({ headless: true, executablePath: process.env.UIED_FIREFOX_BIN })
  : await launchOfflineBrowser()
try {
  const context = await browser.newContext({ serviceWorkers: 'block' })
  const requests = []
  // 入口、目标及可能出现的其他请求都在本地拦截，绝不连接真实订单或支付服务。
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.hostname !== 'nav.invalid') return route.abort()
    requests.push([url.pathname, route.request().headers().referer])
    return route.fulfill({ contentType: 'text/html', body: '<button>start</button>' })
  })
  const page = await context.newPage()
  await page.goto('https://nav.invalid/center')
  await page.addScriptTag({ content: code })
  await page.evaluate(() => {
    document.querySelector('button').onclick = () => { window.sessionTest = window.navigationTest.preparePaymentNavigation() }
  })
  for (const mode of ['cancel', 'complete', 'closed']) {
    const [popup] = await Promise.all([page.waitForEvent('popup'), page.locator('button').click()])
    assert.equal(await popup.evaluate(() => window.opener === null), true)
    if (mode === 'cancel') {
      await Promise.all([popup.waitForEvent('close'), page.evaluate(() => window.sessionTest.dispose())])
    } else {
      const current = mode === 'closed'
      if (current) await popup.close()
      const dest = current ? page : popup
      const target = 'https://nav.invalid/' + mode
      await Promise.all([dest.waitForURL(target), page.evaluate(url => {
        window.sessionTest.navigate(url)
        window.sessionTest.navigate('/duplicate')
        window.sessionTest.dispose()
      }, target)])
      if (!current) {
        assert.equal(await popup.evaluate(() => window.opener === null), true)
        assert.equal(await popup.evaluate(() => document.referrer), '')
        await popup.close()
      }
    }
    assert.equal(context.pages().length, 1)
  }
  assert.deepEqual(requests.map(([path]) => path), ['/center', '/complete', '/closed'])
  console.log('离线窗口生命周期通过', browser.version(), requests.map(([path]) => path))
} finally { await browser.close() }
