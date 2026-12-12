/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import { createHash } from 'node:crypto'
import { createServer as httpServer } from 'node:http'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { createServer } from 'vite'
import { extractStaticRouteInfos, readRouterSource } from './release/lib/vue-router-paths.mjs'

const server = await createServer({
  configFile: false, mode: 'production', resolve: { alias: { '@': resolve('src') } },
  server: { middlewareMode: true, hmr: { server: httpServer() }, watch: null }, optimizeDeps: { disabled: true }
})
try {
  const { constantRoute } = await server.ssrLoadModule('/src/router/router.ts')
  const { getRouteSeoDocument } = await server.ssrLoadModule('/src/services/siteSeo.ts')
  const meta = new Map(constantRoute.map(route => [route.path, route.meta]))
  const routes = extractStaticRouteInfos(readRouterSource()).filter(r => !r.isRedirect)
    .map(({ path }) => ({ path, fullPath: path, meta: meta.get(path) || {} }))
  /** 与预渲染相同的静态路由和配置参数，仅计时元数据生成，不计 Vite 启动和文件 I/O。 */
  const build = () => routes.map(route => getRouteSeoDocument(route, 'https://uiedtool.com'))
  const samples = []
  let result
  for (let i = 0; i < 11; i++) {
    const start = performance.now()
    result = build()
    if (i >= 2) samples.push(performance.now() - start)
  }
  const sha256 = createHash('sha256').update(JSON.stringify(result)).digest('hex')
  samples.sort((a, b) => a - b)
  console.log({ routes: routes.length, medianMs: samples[4], minMs: samples[0], maxMs: samples.at(-1), sha256 })
} finally { await server.close() }
