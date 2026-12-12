/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { runtimeAssetsPlugin } from './runtime-assets.mjs'

test('属性｜旧 PDF、GIF 地址在开发与构建中都只提供指定资源，查询参数不改变内容', () => {
  const resolve = createRequire(import.meta.url).resolve
  const sources = {
    'pdf.min.js': resolve('pdfjs-dist/build/pdf.min.js'),
    'pdf.worker.min.js': resolve('pdfjs-dist/build/pdf.worker.min.js'),
    'js/gif.worker.js': resolve('../../public/workers/gif.worker.js')
  }
  const plugin = runtimeAssetsPlugin()
  const emitted = []
  plugin.generateBundle.call({ emitFile: entry => emitted.push(entry) })
  assert.deepEqual(emitted.map(entry => entry.fileName).sort(), Object.keys(sources).sort())
  let handler
  plugin.configureServer({ middlewares: { use: fn => { handler = fn } } })
  for (const { fileName, type, source } of emitted) {
    assert.equal(type, 'asset')
    const data = readFileSync(sources[fileName])
    assert.ok(data.equals(source))
    for (const suffix of ['', '?v=307', '?next=/a?b', '.map', '/']) {
      for (const method of ['GET', 'HEAD', 'POST', 'OPTIONS']) {
        const results = []
        const headers = {}
        const res = {
          /** 记录开发服务的响应头。 */
          setHeader(key, value) { headers[key] = value },
          /** 收集实际返回的文件字节。 */
          end(bytes) { results.push(bytes) }
        }
        handler({ url: '/' + fileName + suffix, method }, res, () => results.push('next'))
        assert.equal(results.length, 1)
        if ((!suffix || suffix.startsWith('?')) && ['GET', 'HEAD'].includes(method)) {
          assert.match(headers['Content-Type'], /javascript/)
          assert.ok(data.equals(results[0]))
        } else {
          assert.deepEqual(results, ['next'])
          assert.deepEqual(headers, {})
        }
      }
    }
  }
})
