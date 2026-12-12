/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { launchOfflineBrowser, openOfflinePage, serveBuild } from './lib/offline-browser.mjs'

/** 用同一份离线配置响应启动单次冷访问，禁止外网、浏览器缓存和账号状态干扰两版对比。 */
async function measure(browser, base) {
  const page = await openOfflinePage(browser, base)
  try {
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(base, { waitUntil: 'load' })
    await page.getByRole('button', { name: '搜索工具' }).click()
    const input = page.locator('.search-input input')
    await input.waitFor({ state: 'visible' })
    const stats = await page.evaluate(() => {
      const scripts = performance.getEntriesByType('resource').filter(r => new URL(r.name).pathname.endsWith('.js'))
      return {
        domReadyMs: performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd,
        firstContentfulPaintMs: performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
        jsBodyBytes: scripts.reduce((n, r) => n + r.decodedBodySize, 0),
        pdfScriptCount: scripts.filter(r => new URL(r.name).pathname === '/pdf.min.js').length
      }
    })
    assert.ok(stats.firstContentfulPaintMs > 0 && stats.jsBodyBytes > 0)
    await input.fill('Json在线转换')
    const first = page.locator('.instant-result-item').first()
    await first.waitFor({ state: 'visible' })
    assert.match(await first.innerText(), /Json在线转换/)
    await input.press('Enter')
    await page.waitForURL(base + '/tools/json')
    assert.deepEqual(errors, [])
    return stats
  } finally {
    await page.close()
  }
}

/** 输出每项独立的样本中位数和范围，不从单次最快结果推算加速比。 */
function summarize(samples) {
  return Object.fromEntries(Object.keys(samples[0]).map(key => {
    const values = samples.map(item => item[key]).sort((a, b) => a - b)
    return [key, { median: values[Math.floor(values.length / 2)], min: values[0], max: values.at(-1) }]
  }))
}

const dirs = process.argv.slice(2).map(path => resolve(path))
assert.ok(dirs.length === 2 && dirs.every(dir => existsSync(join(dir, 'index.html'))),
  '用法：node scripts/benchmark-homepage.mjs 旧版构建目录 新版构建目录')
const servers = []
const browser = await launchOfflineBrowser()
try {
  for (const outDir of dirs) servers.push(await serveBuild(outDir, 4174 + servers.length))
  const samples = [[], []]
  for (let round = 0; round < 9; round++) {
    for (const i of round % 2 ? [1, 0] : [0, 1]) {
      samples[i].push(await measure(browser, servers[i].origin))
    }
  }
  console.log(JSON.stringify({ browser: browser.version(), before: summarize(samples[0]), after: summarize(samples[1]) }, null, 2))
} finally {
  await browser.close()
  for (const server of servers) server.close()
}
