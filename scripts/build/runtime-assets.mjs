/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'

const resolve = createRequire(import.meta.url).resolve

/** 从已安装的 PDF.js 和唯一的 GIF Worker 提供旧资源地址，保证升级前已打开的页面也能继续处理文件。 */
export function runtimeAssetsPlugin() {
  const assets = new Map([
    ['pdf.worker.min.js', resolve('pdfjs-dist/build/pdf.worker.min.js')],
    ['pdf.min.js', resolve('pdfjs-dist/build/pdf.min.js')],
    ['js/gif.worker.js', resolve('../../public/workers/gif.worker.js')]
  ])
  return {
    name: 'uied-runtime-assets',
    /** 开发服务只处理固定资源的 GET 和 HEAD，忽略查询参数。 */
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = assets.get(req.url?.split('?')[0].slice(1))
        if (!file || !['GET', 'HEAD'].includes(req.method)) return next()
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8')
        res.end(readFileSync(file))
      })
    },
    /** 生成生产包时按原文件名输出，避免与旧客户端缓存的 Worker 路径不一致。 */
    generateBundle() {
      for (const [fileName, file] of assets) {
        this.emitFile({ type: 'asset', fileName, source: readFileSync(file) })
      }
    }
  }
}
