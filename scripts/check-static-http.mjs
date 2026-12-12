/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { get } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const site = resolve(process.argv[2] || 'dist')
const rules = resolve('deploy/nginx/uiedtool.com.fullstack.locations.conf')
const routes = await readFile(join(site, 'frontend-route-allowlist.conf'), 'utf8')
const entries = [...routes.matchAll(/^location = (\S+) \{\n([^}]+)\}/gm)]
assert.ok(entries.length > 0 && entries.length === (routes.match(/^location /gm) || []).length)
const root = '/www/wwwroot/uiedtool.com/app/current/frontend/site'
const scratch = await mkdtemp(join(tmpdir(), 'uied-nginx-'))
const query = '?via=a%2Bb&via=b&next=%2Ftools%2Fjson%3Fx%3D1'
let port
let container

/** 只向本机随机端口发送请求，保留跳转响应供检查，不跟随跳转或访问站外地址。 */
function request(path, method = 'GET', host = 'uiedtool.com') {
  assert.match(path, /^\/(?!\/)/)
  return new Promise((done, reject) => {
    const req = get({ host: '127.0.0.1', port, headers: { host }, path, method }, res => {
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('error', reject)
      res.on('end', () => done({ code: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }))
    })
    req.setTimeout(5000, () => req.destroy(new Error('本机响应超时 ' + path)))
    req.on('error', reject)
  })
}

/** 对真实静态站点分批发请求，限制并发以便在普通开发机复测。 */
async function each(items, check) {
  for (let i = 0; i < items.length; i += 8) await Promise.all(items.slice(i, i + 8).map(check))
}

/** 错误页必须是真 404，返回指定说明和禁止索引的响应头，不允许长期缓存。 */
function checkError(response, path) {
  assert.equal(response.code, 404, path)
  assert.match(response.headers['x-robots-tag'] || '', /noindex/i, path)
  assert.match(response.body.toString(), /页面不存在/, path)
  assert.doesNotMatch(response.headers['cache-control'] || '', /immutable/, path)
}

/** 临时容器按原路径只读挂载生产配置与静态输出，不使用真实站点证书或服务。 */
function docker(...args) {
  return execFileSync('docker', args, { encoding: 'utf8' }).trim()
}

try {
  const config = join(scratch, 'nginx.conf')
  await writeFile(config, 'worker_processes 1;\npid /tmp/server.pid;\nerror_log stderr warn;\nevents {}\n' +
    'http { include /etc/nginx/mime.types; access_log off; server { listen 8080; root ' + root + '; include /etc/nginx/site.rules; } }\n')
  container = docker('run', '--rm', '--pull=never', '--read-only', '--tmpfs', '/tmp', '--tmpfs', '/var/cache/nginx',
    '-d', '-p', '127.0.0.1::8080', '-v', site + ':' + root + ':ro', '-v', rules + ':/etc/nginx/site.rules:ro',
    '-v', config + ':/etc/nginx/nginx.conf:ro', '--entrypoint', 'nginx', 'nginx:1.27-alpine', '-g', 'daemon off;')
  for (let tries = 1; ; tries++) {
    try {
      // Docker 返回容器 ID 时端口有时尚未公布，禁止把空串解析为 0 再请求默认站点。
      const binding = docker('port', container, '8080/tcp')
      assert.match(binding, /^127\.0\.0\.1:[1-9]\d{0,4}$/, '本轮隔离端口尚未就绪')
      port = Number(binding.split(':')[1])
      assert.ok(port <= 65535)
      await request('/', 'HEAD')
      break
    } catch (error) {
      if (tries === 25) throw error
      await delay(100)
    }
  }
  const counts = { 200: 0, 301: 0, 404: 0 }
  await each(entries, async ([, path, rule]) => {
    const result = await request(path + query)
    const file = rule.match(/try_files \/(_prerender\/\S+\.html) =404;/)?.[1]
    const target = rule.match(/return 301 (\S+)\$is_args\$args;/)?.[1]
    if (file) {
      assert.equal(result.code, 200, path)
      assert.ok(result.body.equals(await readFile(join(site, file))), '未返回对应快照 ' + path)
    } else if (target) {
      assert.equal(result.code, 301, path)
      const location = new URL(result.headers.location, 'http://uiedtool.com')
      assert.equal(location.hostname, 'uiedtool.com')
      assert.equal(location.pathname + location.search, target + query, path)
    } else {
      assert.match(rule, /return 404;/)
      checkError(result, path)
    }
    counts[result.code]++
    assert.doesNotMatch(result.headers['cache-control'] || '', /immutable/, path)
  })
  console.log('登记入口', counts)
  const missing = ['/404.html', '/_prerender/index.html', '/frontend-route-allowlist.conf', '/assets/unknown.js', '/missing.svg',
    ...entries.filter(([, , rule]) => rule.includes('try_files')).map(([, path]) => path.replace(/\/$/, '') + '/missing-307')]
  await each([...new Set(missing)], async path => checkError(await request(path + query), path))
  const files = await readdir(join(site, 'assets'), { recursive: true, withFileTypes: true })
  const assets = files.filter(file => file.isFile())
  assert.ok(assets.length > 0)
  await each(assets, async file => {
    const full = join(file.parentPath, file.name)
    const path = full.slice(site.length).split('/').map(encodeURIComponent).join('/')
    const result = await request(path + query, 'HEAD')
    assert.equal(result.code, 200, path)
    assert.equal(Number(result.headers['content-length']), (await stat(full)).size, path)
    assert.match(result.headers['cache-control'] || '', /public, max-age=31536000, immutable/, path)
  })
  for (const path of ['/pdf.min.js', '/pdf.worker.min.js', '/js/gif.worker.js', '/robots.txt', '/sitemap.xml']) {
    const result = await request(path, 'HEAD')
    assert.equal(result.code, 200, path)
    assert.doesNotMatch(result.headers['cache-control'] || '', /immutable/, path)
    const redirect = await request(path + query, 'HEAD', 'www.uiedtool.com')
    assert.equal(redirect.code, 301)
    assert.equal(redirect.headers.location, 'https://uiedtool.com' + path + query)
  }
  console.log('错误路径', new Set(missing).size, '构建资源', assets.length, '固定地址和域名跳转 5 组')
} finally {
  if (container) docker('stop', '-t', '2', container)
  await rm(scratch, { recursive: true, force: true })
}
