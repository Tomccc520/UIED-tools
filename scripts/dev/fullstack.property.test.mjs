/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** 只抽取指定 Bash 函数，测试期间不执行脚本入口、真实服务或端口探测。 */
function functions(script, names) {
  const source = readFileSync(new URL(script, import.meta.url), 'utf8')
  return names.map(name => {
    const body = source.match(new RegExp('^' + name + '\\(\\) \\{\\n[\\s\\S]*?^\\}', 'm'))
    assert.ok(body, name)
    return body[0]
  }).join('\n')
}

/** 在临时工作目录执行函数与替身，返回 stdout；stderr 专门留给日志。 */
function run(code) {
  const root = mkdtempSync(join(tmpdir(), 'uied dev-'))
  try {
    return execFileSync('/bin/bash', ['-euo', 'pipefail', '-c', [
      'ROOT_DIR="$PWD"; LOG_DIR="$PWD"; PID_DIR="$PWD"',
      'log_error_and_exit() { exit 13; }',
      'kill() { if [[ "$1" != -0 ]]; then echo "$1" >> "$ROOT_DIR/stopped"; fi; }',
      'sleep() { :; }; ps() { :; }; curl() { return 1; }; lsof() { return 1; }',
      code
    ].join('\n')], { encoding: 'utf8', cwd: root, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  } finally { rmSync(root, { recursive: true, force: true }) }
}

/** 读取启动脚本中待验证的函数定义。 */
const start = names => functions('start-fullstack.sh', names)
const owners = functions('workspace-process.sh', ['pid_belongs_to_workspace', 'workspace_listener'])
const processMock = [
  'lsof() { case "$*" in *" cwd "*) printf "n%s\\n" "$OWNER" ;; *-tiTCP*) echo 12345 ;; *) return 0 ;; esac; }',
  'port_in_use() { return 0; }; get_listener_pid_by_port() { echo 12345; }'
].join('\n')

test('属性｜固定端口修复必须只在标准输出返回一个端口号，不能把日志写入端口变量', () => {
  const out = run([owners, start(['resolve_port_conflict', 'is_pid_running', 'log_info']), processMock,
    'STRICT_FIXED_PORTS=1; OWNER="$ROOT_DIR/src"',
    'for port in 8003 5179 5180 8091; do resolve_port_conflict "$port" mock "$port.pid"; done'
  ].join('\n'))
  assert.deepEqual(out.split('\n'), ['8003', '5179', '5180', '8091'])
})

test('属性｜相似路径、无归属或旧 PID 均不能把其他目录的监听进程认作本项目', () => {
  const out = run([owners, start(['is_pid_running']), processMock, 'echo 12345 > app.pid',
    'for OWNER in "$ROOT_DIR" "$ROOT_DIR/admin dir" "$ROOT_DIR-old" "$ROOT_DIR 2" "" "/other"; do',
    '  if is_pid_running app.pid 5179; then echo yes; else echo no; fi',
    'done'
  ].join('\n'))
  assert.equal(out, 'yes\nyes\nno\nno\nno\nno')
})

test('属性｜无 PID 文件和有旧记录两种停止路径均只处理本工作区的监听者', () => {
  const out = run([owners, functions('stop-fullstack.sh', ['stop_process_by_pid_file', 'stop_process_by_port']),
    processMock, 'log_info() { :; }',
    'for OWNER in "$ROOT_DIR" "$ROOT_DIR/a" "$ROOT_DIR-old" "/other" ""; do',
    '  stop_process_by_pid_file app 5179',
    '  echo 12345 > app.pid; stop_process_by_pid_file app 5179',
    'done; cat stopped'
  ].join('\n'))
  assert.equal(out, Array(4).fill('12345').join('\n'))
})

test('属性｜首次就绪后连续三次可用才算成功，任意一次掉线或始终未就绪都要失败', () => {
  const out = run([start(['start_background_process']),
    'START_READY_RETRIES=3; log_info() { :; }; spawn_detached_process() { echo 12345; }; is_pid_alive() { return 0; }',
    'is_pid_running() { step=$((step+1)); ((step>0 && ((bits >> (step-1)) & 1) == 1)); }',
    'for ((bits=0;bits<64;bits++)); do',
    '  step=-1; if (start_background_process app mock "$PWD" 5179); then echo "$bits"; fi',
    'done'
  ].join('\n'))
  const expected = Array.from({ length: 64 }, (_, i) => i).filter(bits => {
    const trace = Array.from({ length: 6 }, (_, i) => Boolean(bits & (1 << i)))
    const first = trace.indexOf(true)
    return first >= 0 && first < 3 && trace.slice(first, first + 4).every(Boolean)
  })
  assert.deepEqual(out.split('\n').map(Number), expected)
})

test('属性｜服务健康检查只接受 ok 和 ready 均为布尔真，缺失字段、损坏响应不能通过', () => {
  const values = [true, false, 'true', 1, null, undefined]
  const payloads = [...values.flatMap(ok => values.map(ready => JSON.stringify({ ok, ready }))), '', 'bad', '[]']
  const out = run([functions('check-delivery-readiness.sh', ['check_matting_service']),
    'mark_pass() { echo pass; }; mark_warn() { echo warn; }; curl() { printf "%s" "$MOCK_DATA"; }',
    ...payloads.map(data => "MOCK_DATA='" + data + "'; check_matting_service mock")
  ].join('\n'))
  assert.deepEqual(out.split('\n'), payloads.map((_, i) => i === 0 ? 'pass' : 'warn'))
})

test('属性｜启动 shell 退出后，临时任务独立驻留，标准输入关闭且双路输出仍可写入同一日志', async () => {
  for (const name of ['plain', 'with space', '含中文路径']) {
    const cwd = mkdtempSync(join(tmpdir(), name + '-uied-'))
    try {
      // 子任务只等本测试写出的标记，最长五秒自行退出，不触碰已有进程。
      writeFileSync(join(cwd, 'fixture.py'), [
        'import os, sys, time, pathlib',
        'for i in range(200):',
        '    if pathlib.Path("ready").exists(): break',
        '    time.sleep(0.025)',
        'else: sys.exit(1)',
        'print(os.getpid(), os.getsid(0), len(sys.stdin.read()), flush=True)',
        'print("stderr", file=sys.stderr, flush=True)',
        'pathlib.Path("done").touch()'
      ].join('\n'))
      const pid = Number(execFileSync('/bin/bash', ['-eu', '-c', [
        start(['spawn_detached_process']),
        'spawn_detached_process "$PWD" "exec python3 fixture.py" "$PWD/out.log"'
      ].join('\n')], { cwd, encoding: 'utf8', timeout: 10000 }))
      assert.ok(Number.isInteger(pid) && pid > 1)
      writeFileSync(join(cwd, 'ready'), '')
      for (let i = 0; i < 240 && !existsSync(join(cwd, 'done')); i++) await delay(25)
      assert.ok(existsSync(join(cwd, 'done')), name)
      assert.equal(readFileSync(join(cwd, 'out.log'), 'utf8').trim(), pid + ' ' + pid + ' 0\nstderr')
    } finally { rmSync(cwd, { recursive: true, force: true }) }
  }
})

test('属性｜角色及权限任一项不足才执行补丁，计数查询始终使用 utf8mb4', () => {
  const out = run([start(['apply_role_permission_baseline_patch']),
    'log_info() { :; }; LIKEADMIN_DIR="$PWD"; MYSQL_ROOT_PASSWORD=""; DB_NAME=test',
    'mkdir -p sql/patches; : > sql/patches/20260331_seed_role_permission_baseline.sql',
    'compose_cmd() {',
    '  case "$*" in',
    '    *--default-character-set=utf8mb4*) ;; *) echo wrong-charset >> invalid; return 1 ;;',
    '  esac',
    '  case "$*" in',
    '    *超级管理员*) echo "$((mask & 1))" ;; *运营管理员*) echo "$(((mask >> 1) & 1))" ;;',
    '    *la_system_auth_role*) echo "$((2 + ((mask >> 2) & 1)))" ;;',
    '    *la_system_auth_perm*) echo "$((29 + ((mask >> 3) & 1)))" ;;',
    '    *) echo "$mask" ;;',
    '  esac',
    '}',
    'for ((mask=0;mask<16;mask++)); do apply_role_permission_baseline_patch; done; test ! -e invalid'
  ].join('\n'))
  assert.deepEqual(out.split('\n').map(Number), Array.from({ length: 15 }, (_, i) => i))
})

test('属性｜可选简历反代须在生效的目标区块保留路径，生产 basePath 单独核对', () => {
  const prefix = 'location ^~ /tools/ai-resume/'
  const proxy = 'proxy_pass http://127.0.0.1:3002;'
  const real = readFileSync(new URL('../../deploy/nginx/ai-resume.location.conf', import.meta.url), 'utf8')
  const configs = [
    [real, true], [prefix + ' { ' + proxy + ' }', true], [prefix + '\n{\n  ' + proxy + ' # 文档\n}', true],
    ['# ' + prefix + ' { ' + proxy + ' }', false], [prefix + ' {\n# ' + proxy + '\n}', false],
    [prefix + ' { return 404; } location /other { ' + proxy + ' }', false],
    [real.replace('3002;', '3002/;'), false], [real.replace('3002;', '3003;'), false], ['', false]
  ]
  const lines = [functions('check-production-config.sh', ['read_env_value', 'check_ai_resume_config']),
    'mark_fail() { echo fail; }; mark_pass() { echo pass; }; AI_RESUME_NGINX_FILE=proxy; AI_RESUME_ENV_FILE=site']
  const expected = []
  for (const [file, ok] of configs) for (const base of ['/tools/ai-resume', '/tools/ai-resume/', '']) {
    lines.push("cat > proxy <<'NGINX'", file, 'NGINX', 'echo NEXT_PUBLIC_APP_BASE_PATH=' + base + ' > site', 'check_ai_resume_config')
    expected.push(ok ? 'pass' : 'fail', base === '/tools/ai-resume' ? 'pass' : 'fail')
  }
  assert.deepEqual(run(lines.join('\n')).split('\n'), expected)
})

test('属性｜生产模式只接受三种约定拼写，官网和侧栏品牌校验失败时不提交任何写入', () => {
  const modes = ['release', 'prod', 'production', 'DEBUG', 'test', '', 'production-local']
  const lines = [functions('check-production-config.sh', ['read_env_value', 'require_production_mode']),
    'mark_fail() { echo fail; }; mark_pass() { echo pass; }']
  const expected = []
  for (const mode of modes) for (const value of [mode, mode.toUpperCase(), '"' + mode + '"']) {
    lines.push("echo 'GIN_MODE = " + value + "' > site", 'require_production_mode site')
    expected.push(['release', 'prod', 'production'].includes(mode) ? 'pass' : 'fail')
  }
  lines.push(functions('check-business-smoke.sh', ['json_field', 'check_website_roundtrip', 'check_sidebar_roundtrip']),
    'http_request() {',
    '  if [[ "$1" = POST ]]; then echo sent >> calls; printf "200\\n%s\\n" \'{"code":500}\'; return; fi',
    '  printf \'200\\n{"code":200,"data":{"name":"%s","toolsSidebarBrandText":"%s"}}\\n\' "$web" "$sidebar"',
    '}')
  for (const name of ['UIED-Tools', '', 'Tools', 'UIED-tools']) for (const other of ['UIED-Tools', 'TTools']) {
    lines.push('web=' + name + '; sidebar=' + other + '; : > calls',
      'check_website_roundtrip mock fixture; check_sidebar_roundtrip mock fixture; grep -c sent calls || :')
    expected.push('fail', 'fail', String(Number(name === 'UIED-Tools') + Number(other === 'UIED-Tools')))
  }
  assert.deepEqual(run(lines.join('\n')).split('\n'), expected)
})

test('属性｜侧栏仅在缺项或乱码时同步，读取失败和非数字输出均不应提交补丁', () => {
  const lines = [
    start(['sync_sidebar_menu_defaults_patch']),
    'log_info() { :; }; MYSQL_ROOT_PASSWORD=""; DB_NAME=test; LIKEADMIN_DIR="$PWD"',
    'mkdir -p sql/patches; echo seed > sql/patches/20260404_sync_frontend_sidebar_menu_defaults.sql',
    'compose_cmd() { if [[ "$*" == *-Nse* ]]; then [[ "$probe" != error ]] || return 1; printf "%b\\n" "$probe"; else read -r input; echo "$probe $input"; fi; }'
  ]
  const expected = []
  for (const value of ['error', '', '未就绪', '0\\tinvalid', '5', '5\\t0\\t0']) {
    lines.push('probe="' + value + '"; sync_sidebar_menu_defaults_patch')
  }
  for (let count = 0; count <= 5; count++) for (const bad of [0, 1, 3]) {
    const value = count + '\\t' + bad
    lines.push('probe="' + value + '"; sync_sidebar_menu_defaults_patch')
    if (count < 5 || bad > 0) expected.push(value + ' seed')
  }
  assert.deepEqual(run(lines.join('\n')).split('\n'), expected)
})

test('属性｜按工具目录探测结果启动同步，读取错误不写入，显式强制同步不依赖探测', () => {
  const lines = [
    start(['sync_frontend_tool_menus']),
    'log_info() { :; }; MYSQL_ROOT_PASSWORD=""; DB_NAME=test',
    'mkdir -p scripts/dev; touch scripts/dev/sync-frontend-tool-menus-to-backend.mjs',
    'compose_cmd() { [[ "$FORCE_TOOLS_MENU_SYNC" == 0 ]] || echo unexpected > probe; [[ "$probe" != fail ]] || return 1; echo "$probe"; }',
    'node() { echo "$probe $FORCE_TOOLS_MENU_SYNC $#" "${2:-auto}"; }'
  ]
  const expected = []
  for (const force of [0, 1]) for (const probe of ['0', '1', 'fail', 'invalid', '2']) {
    lines.push('probe=' + probe + '; FORCE_TOOLS_MENU_SYNC=' + force + '; sync_frontend_tool_menus')
    if (force || probe === '1') expected.push(probe + ' ' + force + (force ? ' 2 --force' : ' 1 auto'))
  }
  assert.deepEqual(run([...lines, 'test ! -e probe'].join('\n')).split('\n'), expected)
})
