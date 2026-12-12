/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import { existsSync } from 'node:fs'
import { chromium } from 'playwright'
import { preview } from 'vite'

/** 用本机 Chrome 或已安装的 Playwright 浏览器验证生产构建，无需登录或启动后端。 */
export function launchOfflineBrowser() {
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  return chromium.launch({ headless: true, executablePath: existsSync(chrome) ? chrome : undefined })
}

/** 仅在回环口提供待测静态文件，不读取项目的开发代理配置。 */
export async function serveBuild(outDir, port = 4174) {
  const { httpServer } = await preview({
    configFile: false, logLevel: 'error', build: { outDir }, preview: { host: '127.0.0.1', port }
  })
  return { origin: 'http://127.0.0.1:' + httpServer.address().port, close: () => httpServer.close() }
}

/** 隔离测试流量，禁止真实埋点、第三方 API 和历史账号状态干扰，保留实际构建中的页面与资源。 */
export async function openOfflinePage(browser, origin, width = 1440) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, serviceWorkers: 'block' })
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (!url.pathname.startsWith('/api/') && !url.pathname.endsWith('-proxy')) return route.continue()
    const data = url.pathname === '/api/common/index/config'
      ? { loginEnabled: false, toolsToolRankingEnabled: false } : {}
    return route.fulfill({ json: { code: 200, data } })
  })
  return page
}
