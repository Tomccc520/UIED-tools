/**
 * @description 发布来源回归：隔离 Go 构建命令，确认根仓提交与最终二进制哈希一致。
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-10-21
 */
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'

const packageScript = path.resolve(import.meta.dirname, 'package-fullstack.sh')
const sourceRevision = '0123456789abcdef0123456789abcdef01234567'

/** 函数说明：在临时发布目录运行构建函数，使用 Go 替身记录目标平台和编译参数，结束后清理夹具。 */
const withFixture = (run) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'uied-package-test-'))
  try {
    fs.mkdirSync(path.join(root, 'bin'))
    fs.writeFileSync(path.join(root, 'bin/go'), `#!/usr/bin/env bash
set -eu
printf '%s\\n' "$CGO_ENABLED" "$GOOS" "$GOARCH" "$@" > "$UIEDTOOL_TEST_ROOT/go-call.txt"
while [[ $# -gt 0 ]]; do
  if [[ "$1" == -o ]]; then printf 'fixture-api-bytes' > "$2"; exit 0; fi
  shift
done
exit 2
`, { mode: 0o755 })
    /** 函数说明：加载真实发布函数后重定向输出目录和根仓提交，不运行正式打包入口。 */
    const execute = (script) => spawnSync('bash', ['-c', `source "$1"
RELEASE_DIR="$UIEDTOOL_TEST_ROOT/release"
SOURCE_COMMIT="${sourceRevision}"
${script}`, 'test', packageScript], {
      encoding: 'utf8',
      env: { ...process.env, UIEDTOOL_TEST_ROOT: root, PATH: `${path.join(root, 'bin')}:${process.env.PATH}` }
    })
    run({ root, execute })
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
}

test('API 构建关闭嵌套仓库 VCS 标记，并保留 Linux amd64 无 CGO 目标', () => withFixture(({ root, execute }) => {
  const result = execute('build_server_binary')
  assert.equal(result.status, 0, result.stderr)
  const args = fs.readFileSync(path.join(root, 'go-call.txt'), 'utf8').trim().split('\n')
  assert.deepEqual(args.slice(0, 4), ['0', 'linux', 'amd64', 'build'])
  assert.ok(args.includes('-buildvcs=false'))
  assert.equal(fs.readFileSync(path.join(root, 'release/server/uiedtool-api'), 'utf8'), 'fixture-api-bytes')
}))

test('不同提交和二进制的发布信息、文件清单共同指向当前字节，不能沿用上个摘要', () => withFixture(({ root, execute }) => {
  const build = execute('build_server_binary')
  assert.equal(build.status, 0, build.stderr)
  const dir = path.join(root, 'release')
  const api = path.join(dir, 'server/uiedtool-api')
  /** 在测试进程独立计算文件摘要，覆盖零字节、换行和非文本字节。 */
  const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex')
  const blocks = [fs.readFileSync(api), Buffer.from([0, 10, 255]), Buffer.alloc(4097, 0xac)]
  for (const revision of [sourceRevision, sourceRevision.slice(0, 8) + 'f'.repeat(32)]) {
    for (const bytes of blocks) {
      fs.writeFileSync(api, bytes)
      const result = execute(`SOURCE_COMMIT=${revision}\nwrite_release_info\nwrite_release_manifest`)
      assert.equal(result.status, 0, result.stderr)
      const infoBytes = fs.readFileSync(path.join(dir, 'RELEASE-INFO.json'))
      const info = JSON.parse(infoBytes)
      assert.equal(info.sourceRevision, revision)
      assert.equal(info.apiSha256, digest(bytes))
      assert.equal(info.apiTarget, 'linux/amd64')
      assert.equal(info.cgoEnabled, false)
      const manifest = fs.readFileSync(path.join(dir, 'RELEASE-MANIFEST.txt'), 'utf8').split('\n')
      assert.ok(manifest.includes(`源码提交: ${revision}`))
      const hashes = manifest.filter(line => /^[a-f0-9]{64}  /.test(line))
      assert.deepEqual(hashes.sort(), [digest(infoBytes) + '  ./RELEASE-INFO.json', digest(bytes) + '  ./server/uiedtool-api'].sort())
    }
  }
}))

test('全栈发布拒绝主站或管理端的旧构建', () => withFixture(({ root, execute }) => {
  const paths = {
    'dist/index.html': '<html></html>',
    'dist/_prerender/manifest.json': JSON.stringify({ schemaVersion: 2, appVersion: '3.0.7', routes: [{ path: '/' }] }),
    'dist/_prerender/index.html': '<h1>首页</h1>',
    'dist/frontend-route-allowlist.conf': 'location = / { try_files /_prerender/index.html =404; }',
    'dist/sitemap.xml': '<urlset/>',
    'src/config/prerender-routes.json': '[{"path":"/"}]',
    'backend/likeadmin-go/admin/dist/index.html': '<meta name="uied-release" content="3.0.7" />',
    'backend/likeadmin-go/sql/install.sql': '',
    'deploy.md': ''
  }
  for (const [name, value] of Object.entries(paths)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
    fs.writeFileSync(path.join(root, name), value)
  }
  const check = 'ROOT_DIR="$UIEDTOOL_TEST_ROOT"; BACKEND_DIR="$ROOT_DIR/backend/likeadmin-go"; DEPLOY_DOC="$ROOT_DIR/deploy.md"; VERSION=3.0.7; require_build_artifacts'
  const versions = ['3.0.7', '3.0.6', '3.0.7-rc', '', '3.0.70']
  const manifest = 'dist/_prerender/manifest.json'
  const admin = 'backend/likeadmin-go/admin/dist/index.html'
  for (const webVersion of versions) for (const adminVersion of versions) {
    fs.writeFileSync(path.join(root, manifest), paths[manifest].replace('3.0.7', webVersion))
    fs.writeFileSync(path.join(root, admin), paths[admin].replace('3.0.7', adminVersion))
    const result = execute(check)
    const allowed = webVersion === '3.0.7' && adminVersion === '3.0.7'
    assert.equal(result.status === 0, allowed, JSON.stringify({ webVersion, adminVersion, error: result.stderr }))
    if (!allowed) assert.match(result.stderr, /构建版本不一致/)
  }
}))

test('按发布清单的任意前缀重复复制补丁，目标集合与内容保持一致', () => withFixture(({ root, execute }) => {
  const read = execute('printf "%s\\n" "${RELEASE_PATCH_FILES[@]}"')
  assert.equal(read.status, 0, read.stderr)
  const files = read.stdout.trim().split('\n')
  assert.equal(new Set(files).size, files.length)
  assert.deepEqual(files, [...files].sort(), '补丁顺序应与此前按文件名排序一致')
  assert.ok(!files.includes('20260825_refresh_siliconflow_models.sql'), '禁止再次下发跨渠道替换补丁')
  // 直接约束曾经漏发的补丁与后续兼容版本，避免从错误清单推导预期也跟着通过。
  for (const required of ['20260826_add_ai_provider_models_permission_compatible.sql', '20260826_restore_uied_tools_brand.sql',
    '20260828_merge_hot_tools_into_advertising.sql', '20260828_add_nine_patch_tool.sql']) {
    assert.ok(files.includes(required), '公开发布清单缺少 ' + required)
  }
  for (const file of files) assert.match(file, /^\d{8}_[a-z0-9_]+\.sql$/i)
  for (let size = 0; size <= files.length; size++) {
    const target = path.join(root, 'patches-' + size)
    fs.mkdirSync(target)
    const subset = files.slice(0, size)
    const command = 'RELEASE_PATCH_FILES=(' + subset.join(' ') + ')\n' +
      'RUNTIME_DIR="$UIEDTOOL_TEST_ROOT/patches-' + size + '"\n' +
      'for i in 1 2; do copy_release_database_patches "$RUNTIME_DIR"; write_database_patch_manifest; done'
    const result = execute(command)
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(fs.readdirSync(target).sort(), [...subset, 'DATABASE-PATCHES.sha256'].sort())
    const expected = []
    for (const name of subset) {
      const source = path.resolve(import.meta.dirname, '../../backend/likeadmin-go/sql/patches', name)
      assert.deepEqual(fs.readFileSync(path.join(target, name)), fs.readFileSync(source))
      expected.push(crypto.createHash('sha256').update(fs.readFileSync(source)).digest('hex') + '  ' + name + '\n')
    }
    assert.equal(fs.readFileSync(path.join(target, 'DATABASE-PATCHES.sha256'), 'utf8'), expected.join(''))
  }
}))
