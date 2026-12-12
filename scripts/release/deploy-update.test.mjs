/**
 * @description 发布失败恢复回归：使用临时站点与可控 Nginx，避免操作真实服务。
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-10-18
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'

const deployScript = path.resolve(import.meta.dirname, 'deploy-update.sh')

/** 函数说明：创建独立站点夹具和可控的 Nginx 命令；测试结束删除所有临时文件。 */
const withFixture = (run) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'uied-deploy-test-'))
  try {
    fs.mkdirSync(path.join(root, 'backup'))
    fs.mkdirSync(path.join(root, 'release/nginx'), { recursive: true })
    fs.writeFileSync(path.join(root, 'release/nginx/uiedtool.com.fullstack.locations.conf'), 'new config\n')
    const nginx = path.join(root, 'nginx')
    fs.writeFileSync(nginx, `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$UIEDTOOL_TEST_ROOT/nginx.log"
case "$*" in
  -t) [[ "\${NGINX_TEST_FAIL_TEST:-0}" != 1 ]] ;;
  '-s reload') [[ "\${NGINX_TEST_FAIL_RELOAD:-0}" != 1 ]] ;;
  *) exit 2 ;;
esac
`, { mode: 0o755 })
    /** 函数说明：仅加载发布函数，并用环境变量将配置和站点写入临时目录。 */
    const execute = (script) => spawnSync('bash', ['-c', `source "$1"\n${script}`, 'test', deployScript], {
      encoding: 'utf8',
      env: {
        ...process.env,
        UIEDTOOL_TEST_ROOT: root,
        UIEDTOOL_SITE_ROOT: root,
        UIEDTOOL_NGINX_BIN: nginx,
        UIEDTOOL_NGINX_EXTENSION_FILE: path.join(root, 'extension/site.conf')
      }
    })
    run({ root, execute })
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
}

test('新路由配置通过校验才 reload，并保存升级前文件', () => withFixture(({ root, execute }) => {
  fs.mkdirSync(path.join(root, 'extension'))
  fs.writeFileSync(path.join(root, 'extension/site.conf'), 'old config\n')
  const result = execute('backup_nginx_config "$UIEDTOOL_TEST_ROOT/backup"\npublish_nginx_config "$UIEDTOOL_TEST_ROOT/release"')
  assert.equal(result.status, 0, result.stderr)
  assert.equal(fs.readFileSync(path.join(root, 'extension/site.conf'), 'utf8'), 'new config\n')
  assert.equal(fs.readFileSync(path.join(root, 'backup/nginx-extension.conf'), 'utf8'), 'old config\n')
  assert.equal(fs.readFileSync(path.join(root, 'nginx.log'), 'utf8'), '-t\n-s reload\n')
}))

test('配置校验失败不 reload，恢复升级前配置', () => withFixture(({ root, execute }) => {
  fs.mkdirSync(path.join(root, 'extension'))
  fs.writeFileSync(path.join(root, 'extension/site.conf'), 'old config\n')
  const result = execute(`backup_nginx_config "$UIEDTOOL_TEST_ROOT/backup"
export NGINX_TEST_FAIL_TEST=1
if publish_nginx_config "$UIEDTOOL_TEST_ROOT/release"; then exit 9; fi
restore_nginx_config "$UIEDTOOL_TEST_ROOT/backup"`)
  assert.equal(result.status, 0, result.stderr)
  assert.equal(fs.readFileSync(path.join(root, 'extension/site.conf'), 'utf8'), 'old config\n')
  assert.equal(fs.readFileSync(path.join(root, 'nginx.log'), 'utf8'), '-t\n')
}))

test('reload 失败后可恢复旧 release、公开文件、API 与路由配置', () => withFixture(({ root, execute }) => {
  fs.mkdirSync(path.join(root, 'public'))
  fs.mkdirSync(path.join(root, 'app/releases/previous'), { recursive: true })
  fs.mkdirSync(path.join(root, 'extension'))
  fs.writeFileSync(path.join(root, 'public/index.html'), 'old page')
  fs.writeFileSync(path.join(root, 'extension/site.conf'), 'old config\n')
  const previous = path.join(root, 'app/releases/previous')
  fs.symlinkSync(path.join(root, 'release'), path.join(root, 'app/current'))
  const result = execute(`backup_nginx_config "$UIEDTOOL_TEST_ROOT/backup"
tar -czf "$UIEDTOOL_TEST_ROOT/backup/public.tar.gz" -C "$UIEDTOOL_TEST_ROOT" public
printf 'new page' > "$UIEDTOOL_TEST_ROOT/public/index.html"
export NGINX_TEST_FAIL_RELOAD=1
if publish_nginx_config "$UIEDTOOL_TEST_ROOT/release"; then exit 9; fi
unset NGINX_TEST_FAIL_RELOAD
# 测试替身只记录 API 重启，不创建容器或更改真实用户权限。
chown() { return 0; }
start_api_container() { printf 'restored' > "$UIEDTOOL_TEST_ROOT/api-restored"; }
wait_for_health() { return 0; }
rollback_release "$UIEDTOOL_TEST_ROOT/app/releases/previous" "$UIEDTOOL_TEST_ROOT/backup"`)
  assert.equal(result.status, 0, result.stderr)
  assert.equal(fs.readlinkSync(path.join(root, 'app/current')), previous)
  assert.equal(fs.readFileSync(path.join(root, 'public/index.html'), 'utf8'), 'old page')
  assert.equal(fs.readFileSync(path.join(root, 'extension/site.conf'), 'utf8'), 'old config\n')
  assert.equal(fs.readFileSync(path.join(root, 'api-restored'), 'utf8'), 'restored')
  assert.equal(fs.readFileSync(path.join(root, 'nginx.log'), 'utf8'), '-t\n-s reload\n-t\n-s reload\n')
}))

test('首次安装失败时删除本轮新建的扩展文件', () => withFixture(({ root, execute }) => {
  const result = execute(`backup_nginx_config "$UIEDTOOL_TEST_ROOT/backup"
export NGINX_TEST_FAIL_TEST=1
if publish_nginx_config "$UIEDTOOL_TEST_ROOT/release"; then exit 9; fi
restore_nginx_config "$UIEDTOOL_TEST_ROOT/backup"`)
  assert.equal(result.status, 0, result.stderr)
  assert.equal(fs.existsSync(path.join(root, 'extension/site.conf')), false)
}))

test('API 环境文件准备失败时返回失败，不继续启动容器', () => withFixture(({ root, execute }) => {
  const result = execute(`cp() { return 1; }
docker() { printf 'unexpected' > "$UIEDTOOL_TEST_ROOT/docker-called"; }
if start_api_container; then exit 9; fi`)
  assert.equal(result.status, 0, result.stderr)
  assert.equal(fs.existsSync(path.join(root, 'docker-called')), false)
}))

test('静态文件复制中断后恢复旧页面与版本链接', () => withFixture(({ root, execute }) => {
  fs.mkdirSync(path.join(root, 'public'))
  fs.mkdirSync(path.join(root, 'app/releases/previous'), { recursive: true })
  fs.writeFileSync(path.join(root, 'public/index.html'), 'old page')
  fs.symlinkSync(path.join(root, 'app/releases/previous'), path.join(root, 'app/current'))
  const result = execute(`backup_nginx_config "$UIEDTOOL_TEST_ROOT/backup"
tar -czf "$UIEDTOOL_TEST_ROOT/backup/public.tar.gz" -C "$UIEDTOOL_TEST_ROOT" public
rsync() { printf 'partial page' > "$PUBLIC_DIR/index.html"; return 1; }
chown() { return 0; }
start_api_container() { return 0; }
wait_for_health() { return 0; }
if publish_frontend_files "$UIEDTOOL_TEST_ROOT/release"; then exit 9; fi
rollback_release "$UIEDTOOL_TEST_ROOT/app/releases/previous" "$UIEDTOOL_TEST_ROOT/backup"`)
  assert.equal(result.status, 0, result.stderr)
  assert.equal(fs.readFileSync(path.join(root, 'public/index.html'), 'utf8'), 'old page')
  assert.equal(fs.readlinkSync(path.join(root, 'app/current')), path.join(root, 'app/releases/previous'))
}))

test('旧 API 回滚后不健康时明确报失败，不误认容器启动就是恢复完成', () => withFixture(({ root, execute }) => {
  fs.mkdirSync(path.join(root, 'public'))
  fs.mkdirSync(path.join(root, 'app/releases/previous'), { recursive: true })
  fs.writeFileSync(path.join(root, 'public/index.html'), 'old page')
  const result = execute(`backup_nginx_config "$UIEDTOOL_TEST_ROOT/backup"
tar -czf "$UIEDTOOL_TEST_ROOT/backup/public.tar.gz" -C "$UIEDTOOL_TEST_ROOT" public
chown() { return 0; }
start_api_container() { return 0; }
wait_for_health() { return 1; }
rollback_release "$UIEDTOOL_TEST_ROOT/app/releases/previous" "$UIEDTOOL_TEST_ROOT/backup"`)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /旧版本 API 尚未恢复健康/)
}))

/** 创建只含文本标记的假 SQL。数据库连接、备份、查询和执行均为本地替身，校验使用真实摘要。 */
function migrationFixture(root, execute) {
  const dir = path.join(root, '增量 目录')
  const manifest = path.join(root, 'release/DATABASE-PATCHES.sha256')
  const log = path.join(root, 'activity')
  fs.mkdirSync(dir)
  const names = ['20260823_first.sql', '20260828_second.sql', '20260828_third.sql']
  const discarded = '20260825_refresh_siliconflow_models.sql'
  for (const name of [...names, discarded, 'install.sql', '20261201_leftover.sql']) fs.writeFileSync(path.join(dir, name), name + '\n')
  /** 独立计算夹具的发布摘要，构造本次增量清单。 */
  const checksum = name => createHash('sha256').update(name + '\n').digest('hex') + '  ' + name + '\n'
  const lines = names.map(checksum)
  /** 对每份清单执行真实升级函数，返回状态及数据库替身收到的操作。 */
  function apply(body, scenario = 'normal') {
    if (body !== null) fs.writeFileSync(manifest, body)
    fs.writeFileSync(log, '')
    const result = execute([
      'SCRIPT_DIR="$UIEDTOOL_TEST_ROOT/增量 目录"; log="$UIEDTOOL_TEST_ROOT/activity"',
      'scenario=' + scenario,
      'command -v sha256sum >/dev/null || sha256sum() { shasum -a 256 "$@"; }',
      'command -v sha1sum >/dev/null || sha1sum() { shasum -a 1 "$@"; }',
      'load_database_connection() { echo forbidden >> "$log"; return 1; }',
      'backup_database() { echo backup >> "$log"; if [[ "$scenario" == swap ]]; then echo stale > "$SCRIPT_DIR/20260823_first.sql"; fi; [[ "$scenario" != backup_error ]]; }',
      'ensure_upgrade_log_table() { echo history >> "$log"; }',
      'database_query() { if [[ "$scenario" == read_error ]]; then return 1; fi; if [[ -f "$SCRIPT_DIR/$patch_name.done" ]]; then cat "$SCRIPT_DIR/$patch_name.done"; fi; }',
      'mysql() { read -r row; echo "$row" >> "$log"; [[ "$scenario" != write_error ]]; }',
      'record_patch_status() { echo "success|$3" > "$SCRIPT_DIR/$2.done"; echo "record $2" >> "$log"; }',
      'apply_database_patches "$UIEDTOOL_TEST_ROOT/release/DATABASE-PATCHES.sha256" "$UIEDTOOL_TEST_ROOT/backup"'
    ].join('\n'))
    return { ...result, activity: fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) }
  }
  return { apply, dir, lines, names, checksum, discarded }
}

test('属性｜无效清单、非增量 SQL、丢失或被修改的末项必须在首次数据库访问前被拒绝', () => withFixture(({ root, execute }) => {
  const { apply, dir, lines, names, checksum, discarded } = migrationFixture(root, execute)
  const [a, b] = lines
  for (const body of [null, 'invalid\n', b + a, a + a, a + checksum('install.sql'), a + checksum(discarded),
    a + checksum('../outside.sql'), a + checksum('20261201_missing.sql'), a + b.replace(/^./, b.startsWith('0') ? '1' : '0')]) {
    const result = apply(body)
    assert.notEqual(result.status, 0, JSON.stringify(body))
    assert.deepEqual(result.activity, [], JSON.stringify(body))
  }
  const last = path.join(dir, names[2])
  const original = last + '.old'
  fs.renameSync(last, original)
  fs.symlinkSync(original, last)
  const result = apply(lines.join(''))
  assert.notEqual(result.status, 0)
  assert.deepEqual(result.activity, [])
}))

test('属性｜清单各子集仅按顺序执行一次，目录残留不参与，摘要变化只重放对应项', () => withFixture(({ root, execute }) => {
  const { apply, dir, lines, names } = migrationFixture(root, execute)
  for (let mask = 0; mask < 8; mask++) {
    for (const name of names) fs.rmSync(path.join(dir, name + '.done'), { force: true })
    const selected = names.filter((_, i) => mask & (1 << i))
    const body = lines.filter((_, i) => mask & (1 << i)).join('')
    const init = mask ? ['backup', 'history'] : []
    for (let round = 0; round < 3; round++) {
      const expected = round === 0 ? selected : round === 1 ? [] : selected.slice(-1)
      if (round === 2 && expected.length) fs.writeFileSync(path.join(dir, expected[0] + '.done'), 'success|previous')
      const result = apply(body)
      assert.equal(result.status, 0, result.stderr)
      assert.deepEqual(result.activity, [...init, ...expected.flatMap(name => [name, 'record ' + name])])
    }
  }
}))

test('属性｜备份、读取记录或写入失败均停止，备份时原文件更换也只执行已核验副本', () => withFixture(({ root, execute }) => {
  const { apply, lines, names } = migrationFixture(root, execute)
  for (const [step, expected] of [
    ['backup_error', ['backup']], ['read_error', ['backup', 'history']], ['write_error', ['backup', 'history', names[0]]]
  ]) {
    const result = apply(lines.join(''), step)
    assert.notEqual(result.status, 0)
    assert.deepEqual(result.activity, expected)
  }
  const result = apply(lines[0], 'swap')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(result.activity, ['backup', 'history', names[0], 'record ' + names[0]])
}))
