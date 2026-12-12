/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import { createServer } from 'vite'
import { computed, reactive } from 'vue'
import { createServer as createHttpServer } from 'node:http'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import assert from 'node:assert/strict'

/** 载入工作区的真实工具目录与服务，避免把转译、构建和网络计入 CPU 耗时。 */
async function loadModules() {
  const server = await createServer({
    configFile: false, resolve: { alias: { '@': resolve('src') } },
    server: { middlewareMode: true, hmr: { server: createHttpServer() }, watch: null }, optimizeDeps: { disabled: true }
  })
  try {
    return await Promise.all(['components/Tools/tools', 'services/toolCatalog', 'utils/toolSearch']
      .map(name => server.ssrLoadModule('/src/' + name + '.ts')))
  } finally {
    await server.close()
  }
}

/** 同一任务预热后采样九轮，按每批次的中位毫秒数输出，附带消费结果的校验值。 */
function measure(task) {
  let checksum = 0
  for (let i = 0; i < 3; i++) checksum += task()
  const samples = []
  for (let i = 0; i < 9; i++) {
    const start = performance.now()
    let count = 0
    do {
      checksum += task()
      count++
    } while (performance.now() - start < 35)
    samples.push((performance.now() - start) / count)
  }
  assert.ok(Number.isFinite(checksum) && checksum > 0)
  return Number(samples.sort((a, b) => a - b)[4].toFixed(4))
}

const [registry, catalog, search] = await loadModules()
const categories = registry.getToolsCate()
const all = catalog.flattenToolsFromCategories(categories)
const state = reactive(categories)
const inputs = all.map(tool => tool.url + '#entry')
const ranking = inputs.filter((_, i) => i % Math.ceil(inputs.length / 12) === 0)
const queries = ['图', '图片', '图片压', '图片压缩', 'p', 'pd', 'pdf', 'pdf 合并', 'json', '二维码', 'video', '去背景']
const tools = reactive(all)

/** 模拟详情标题的响应式查找，目录改变时由 Vue 重新求值。 */
const lookup = computed(() => catalog.createToolLookup
  ? catalog.createToolLookup(state)
  : path => catalog.findToolByUrl(state, path))
/** 模拟本地联想的逐字输入；新索引按工具快照创建，老版本每次直接检索。 */
const prepareSearch = () => search.createToolSearch
  ? search.createToolSearch(all)
  : query => search.searchToolsByQuery(tools, query, 8)
const match = prepareSearch()

/** 批量查找并校验每个路径的目录身份，任何漏项均中止基准。 */
function visit(find, paths) {
  let sum = 0
  for (const path of paths) {
    const tool = find(path)
    if (!tool) throw new Error('未找到 ' + path)
    sum += tool.title.length
  }
  return sum
}

console.log(JSON.stringify({
  node: process.version, tools: all.length, ranking: ranking.length, queries: queries.length,
  // 首次加载包含建索引，重复切换详情沿用同一目录。热榜每个批次都重新建索引。
  coldDetailMs: measure(() => visit(catalog.createToolLookup
    ? catalog.createToolLookup(state) : path => catalog.findToolByUrl(state, path), inputs.slice(-1))),
  allDetailsMs: measure(() => visit(lookup.value, inputs)),
  rankingMs: measure(() => visit(catalog.createToolLookup
    ? catalog.createToolLookup(categories) : path => catalog.findToolByUrl(categories, path), ranking)),
  coldSearchMs: measure(() => prepareSearch()('图片压缩', 8).length),
  typingMs: measure(() => queries.reduce((n, q) => n + match(q, 8).length, 0))
}, null, 2))
