/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadEnv } from 'vite'
import { launchOfflineBrowser, openOfflinePage, serveBuild } from './lib/offline-browser.mjs'

const resumeEnabled = loadEnv('production', process.cwd(), 'VITE_ENABLE_AI_RESUME').VITE_ENABLE_AI_RESUME === 'true'

/** 从生产页面清单枚举入口，避免只检查构建成功或把元数据页误当作交互页面。 */
function readPaths(outDir) {
  const manifest = JSON.parse(readFileSync(resolve(outDir, '_prerender/manifest.json'), 'utf8'))
  const paths = [...manifest.routes.map(row => row.path), ...manifest.metadataPaths]
  assert.ok(paths.length > 0 && new Set(paths).size === paths.length)
  assert.ok(paths.every(path => path.startsWith('/') && !path.startsWith('//')))
  return paths
}

/** 直接打开每个路由，校验运行时挂载、规范链接、脚本样式加载和未捕获异常。 */
async function checkRoute(browser, origin, path) {
  const errors = new Set()
  const page = await openOfflinePage(browser, origin)
  page.on('pageerror', error => errors.add(error.message))
  page.on('response', response => {
    const url = new URL(response.url())
    const type = response.request().resourceType()
    if (url.origin !== origin || !['script', 'stylesheet', 'image', 'font'].includes(type)) return
    if (response.status() >= 400 || response.headers()['content-type']?.includes('text/html')) {
      errors.add(type + ' ' + response.status() + ' ' + url.pathname)
    }
  })
  try {
    // 两条旧入口由路由守卫跳转。只在浏览器内确认准确目标，不访问外站或独立服务。
    const destination = path === '/tools/ai-ranking' ? 'https://hao.uied.cn/'
      : path === '/tools/ai/resume' && resumeEnabled ? origin + '/tools/ai-resume' : null
    if (destination) {
      await page.route(destination, route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<title>UIED redirect</title>' }))
    }
    await page.goto(origin + path, { waitUntil: 'domcontentloaded', timeout: 15000 })
    if (destination) {
      await page.waitForURL(destination, { timeout: 6500 })
      assert.equal(await page.title(), 'UIED redirect')
      return [...errors]
    }
    const expectedPath = path === '/tools/ai/resume' ? '/' : path
    await page.waitForFunction(expected => {
      const app = document.querySelector('#app[data-v-app]')
      const canonical = document.querySelector('link[rel="canonical"]')
      return app?.childElementCount && canonical?.href && new URL(canonical.href).pathname === expected && location.pathname === expected
    }, expectedPath, { timeout: 6500 })
    if (path === '/tools/asciiwordpic') {
      await page.waitForFunction(() => document.querySelector('pre code')?.textContent.trim(), undefined, { timeout: 6500 })
    }
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))))
  } catch (error) {
    errors.add(error.message.split('\n')[0] + ' ' + page.url())
  } finally {
    await page.close()
  }
  return [...errors]
}

const dir = resolve(process.argv[2] || 'dist')
const paths = process.argv.slice(3).length ? process.argv.slice(3) : readPaths(dir)
const browser = await launchOfflineBrowser()
let server
try {
  server = await serveBuild(dir)
  const failures = []
  let processed = 0
  const remaining = paths.values()
  /** 每个页面使用独立浏览器上下文；限制并发，避免多个媒体编辑器同时占用过多内存。 */
  async function worker() {
    for (const path of remaining) {
      const errors = await checkRoute(browser, server.origin, path)
      if (errors.length) {
        failures.push({ path, errors })
        console.error(JSON.stringify({ path, errors }))
      }
      if (++processed % 25 === 0) console.log(processed + '/' + paths.length)
    }
  }
  await Promise.all([worker(), worker(), worker()])
  console.log(JSON.stringify({ total: processed, failed: failures.length, passed: processed - failures.length }))
  if (failures.length) process.exitCode = 1
} finally {
  await browser.close()
  server?.close()
}
