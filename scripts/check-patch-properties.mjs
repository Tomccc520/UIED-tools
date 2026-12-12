/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import { buildConfigUpsertSql } from './lib/config-upsert.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'

/** 只读取仓内 SQL，不连接开发库，也不读取业务配置。 */
const sql = name => readFileSync(new URL('../backend/likeadmin-go/sql/' + name, import.meta.url), 'utf8')
const install = sql('install.sql')
const schema = ['system_auth_menu', 'system_auth_perm', 'system_auth_role', 'system_config', 'system_auth_dept', 'notice_setting'].map(name => {
  const table = 'CREATE TABLE `la_' + name + '`'
  const start = install.indexOf(table)
  const end = install.indexOf(';\n', start)
  assert.ok(start >= 0 && end > start, table)
  return install.slice(start, end + 1)
}).join('\n')
const patches = [
  '20260404_sync_frontend_sidebar_menu_defaults', '20260405_rename_official_site_menu_labels',
  '20260826_add_operation_advertising_menu_mysql56', '20260826_add_ai_provider_models_permission_compatible',
  '20260826_restore_uied_tools_brand'
].map(name => sql('patches/' + name + '.sql')).concat(
  buildConfigUpsertSql('toolsCategoryTree', '["工具🏷️"]'),
  buildConfigUpsertSql('toolConsumeRules', '[{"points":0}]', false, false, 'login')
).join('\n')

const sidebarNames = ['toolsSidebarRecommend', 'toolsSidebarBottomLinks', 'toolsSidebarCategoryMenus', 'toolsSidebarMenuBlocks', 'toolsAiToolboxSidebarMenus']
/** 生成包含表情、合法查询串和主动置空的运营列表，区分覆盖、过滤和重新排序。 */
function sidebarValue(index) {
  return index === 1 ? '[]' : JSON.stringify([{ title: '运营🧩' + index, link: '/tools/unit?active=length&next=?' }])
}

/** 枚举旧菜单、角色授权、缺失或重复的品牌行。仅在临时容器内创建全新表。 */
function setup(mask) {
  const seed = [
    'CREATE DATABASE case_' + mask + ' CHARACTER SET utf8mb4; USE case_' + mask + ';', schema,
    "INSERT INTO la_system_auth_role(id,name) VALUES (1,'超级管理员'),(2,'运营管理员'),(3,'审核员');",
    "INSERT INTO la_system_auth_menu(id,menu_type,perms) VALUES (1,'C','setting:website:sidebar:detail'),(2,'C','setting:website:catalog:detail'),(3,'A','unrelated');",
    "INSERT INTO la_system_config (type,name,value) VALUES ('other','name','custom');"
  ]
  if (mask & 1) seed.push("INSERT INTO la_system_auth_menu(id,menu_type,paths) VALUES (4,'M','operation');")
  if (mask & 2) seed.push("INSERT INTO la_system_auth_menu(id,menu_type,component) VALUES (5,'C','operation/advertising/index');")
  if (mask & 4) seed.push("INSERT INTO la_system_auth_menu(id,menu_type,perms) VALUES (6,'C','setting:ai:provider:detail');")
  if (mask & 8) seed.push("INSERT INTO la_system_auth_perm(id,role_id,menu_id) VALUES ('perm',3,6);")
  if (mask & 16) seed.push("INSERT INTO la_system_config(type,name,value) VALUES ('website','name','Tools'),('website','name','TTools');")
  if (mask & 1) seed.push("INSERT INTO la_system_config(type,name,value) VALUES ('website','toolsCategoryTree','custom');")
  if (mask & 2) seed.push("INSERT INTO la_system_config(type,name,value) VALUES ('login','toolConsumeRules','[]');")
  for (const [index, name] of sidebarNames.entries()) if (mask & (1 << index)) {
    seed.push(`INSERT INTO la_system_config(type,name,value) VALUES ('website','${name}','${sidebarValue(index)}');`)
  }
  return seed.join('\n')
}

// 只比较业务字段，执行时间和自增游标不属于业务结果。
const snapshot = [
  "SELECT '---snapshot---';",
  'SELECT id,pid,menu_type,menu_name,perms,paths,component,is_show,is_disable FROM la_system_auth_menu ORDER BY id;',
  'SELECT p.role_id,m.perms FROM la_system_auth_perm p JOIN la_system_auth_menu m ON p.menu_id=m.id ORDER BY p.role_id,m.perms;',
  'SELECT type,name,value FROM la_system_config ORDER BY id;'
].join('\n')

/** 对比完整业务快照和独立的菜单、父子关系、角色及品牌预期，防止只比较两次相同的错误结果。 */
function verify(text, mask) {
  const blocks = text.trim().split('---snapshot---\n').slice(1).map(block => block.trim())
  assert.equal(blocks.length, 3)
  assert.equal(blocks[1], blocks[0])
  assert.equal(blocks[2], blocks[0])
  const rows = blocks[0].split('\n').map(row => row.split('\t'))
  const menus = rows.filter(row => row.length === 9)
  /** 权限键应唯一，以便核对父子关系。 */
  const unique = perm => {
    const matched = menus.filter(row => row[4] === perm)
    assert.equal(matched.length, 1, perm)
    return matched[0]
  }
  assert.equal(unique('setting:website:sidebar:detail')[3], '菜单设置')
  assert.equal(unique('setting:website:catalog:detail')[3], '工具主数据')
  const operation = ['operation:manage', 'operation:advertising:detail', 'operation:advertising:save']
  const [parent, detail, save] = operation.map(unique)
  assert.equal(detail[1], parent[0])
  assert.equal(save[1], detail[0])
  const provider = 'setting:ai:provider:models'
  if (mask & 4) assert.equal(unique(provider)[1], '6')
  else assert.ok(!menus.some(row => row[4] === provider))
  const expected = [1, 2].flatMap(role => operation.map(name => role + ':' + name))
  if ((mask & 12) === 12) expected.push('3:setting:ai:provider:detail', '3:' + provider)
  assert.deepEqual(rows.filter(row => row.length === 2).map(row => row.join(':')).sort(), expected.sort())
  /** 获取站点分组指定名称的所有值，检查历史重复行。 */
  const values = name => rows.filter(row => row[0] === 'website' && row[1] === name).map(row => row[2])
  assert.deepEqual(values('name'), Array(mask & 16 ? 2 : 1).fill('UIED-Tools'))
  assert.deepEqual(values('toolsCategoryTree'), [mask & 1 ? 'custom' : '["工具🏷️"]'])
  assert.deepEqual(rows.filter(row => row[0] === 'login'), [['login', 'toolConsumeRules', '[{"points":0}]']])
  assert.deepEqual(values('toolsSidebarBrandText'), ['UIED-Tools'])
  assert.deepEqual(values('shopName'), ['uiedtool.com'])
  assert.ok(rows.some(row => row.join(':') === 'other:name:custom'))
  for (const [index, key] of sidebarNames.entries()) {
    const config = values(key)
    assert.equal(config.length, 1)
    if (mask & (1 << index)) assert.equal(config[0], sidebarValue(index), key)
    else {
      const defaults = JSON.parse(config[0])
      assert.ok(Array.isArray(defaults), key)
      // 菜单样式模块默认就是空数组，其他栏目有各自的首项和条数。
      assert.equal(defaults.length, [6, 3, 11, 0, 2][index], key)
      assert.equal(defaults[0]?.link, ['#recommend-hot', '/changelog', '/tools/ai/toolbox', undefined, '#ai-highlight'][index], key)
    }
  }
}

/** 只读取当前增量清单，用于在空测试库中确认所有现行补丁都不会改写模型。 */
function releaseSQL() {
  const script = new URL('./release/package-fullstack.sh', import.meta.url)
  const files = execFileSync('/bin/bash', ['-eu', '-c', 'source "$1"; printf "%s\\n" "${RELEASE_PATCH_FILES[@]}"',
    'audit', fileURLToPath(script)], { encoding: 'utf8' }).trim().split('\n')
  assert.deepEqual(files, [...new Set(files)].sort())
  assert.ok(!files.includes('20260825_refresh_siliconflow_models.sql'))
  return files.map(name => {
    assert.match(name, /^\d{8}_[a-z0-9_]+\.sql$/)
    return sql('patches/' + name)
  }).join('\n')
}

/** 相同输入对照当前增量清单与单独指定的退役补丁，后者保留非零退出码用于复现误改。 */
function verifyModels(query) {
  const legacy = process.argv.includes('--models-only')
  const migration = legacy ? sql('patches/20260825_refresh_siliconflow_models.sql') : releaseSQL()
  const old = [
    ...['Llama-70B', 'Llama-8B', 'Qwen-32B', 'Qwen-14B', 'Qwen-7B'].map(s => 'deepseek-ai/DeepSeek-R1-Distill-' + s),
    'deepseek-ai/DeepSeek-V3', 'Qwen/Qwen2.5-72B-Instruct', 'THUDM/glm-4-9b-chat'
  ]
  const statements = ['CREATE DATABASE model_checks CHARACTER SET utf8mb4; USE model_checks;', schema]
  const originals = []
  for (const model of old) {
    const rows = [
      { provider: 'siliconflow', label: 'SiliconFlow', defaultModel: model, apiKey: 'fixture', description: '历史模型 ' + model },
      { provider: 'other', label: '自定义', defaultModel: model },
      { provider: 'local', label: '本地', defaultModel: model + '-custom' }
    ]
    originals.push(rows)
    statements.push("INSERT INTO la_system_config(type,name,value) VALUES ('ai_model','ai_provider_configs',0x" +
      Buffer.from(JSON.stringify(rows)).toString('hex') + ');')
  }
  const snapshot = "SELECT value FROM la_system_config WHERE type='ai_model' AND name='ai_provider_configs' ORDER BY id;"
  const raw = query([...statements, migration, snapshot, migration, snapshot].join('\n')).trim().split('\n')
  if (!legacy) {
    const expected = originals.map(rows => JSON.stringify(rows))
    assert.deepEqual(raw, [...expected, ...expected], '增量清单改写了模型配置，兼容映射应仅在 Go 层处理')
    console.log('现行增量清单执行两次，八个旧 ID 的三类渠道原始配置逐字节一致')
    return
  }
  const results = raw.map(line => JSON.parse(line))
  assert.deepEqual(results.slice(0, old.length), results.slice(old.length), '重复迁移发生变化')
  const changed = { description: 0, provider: 0, suffix: 0 }
  for (const [i, original] of originals.entries()) {
    const [row, other, local] = results[i]
    const target = i < 6 ? 'deepseek-ai/DeepSeek-V3.2' : i === 6 ? 'Qwen/Qwen3-32B' : 'Qwen/Qwen3-8B'
    assert.equal(row.defaultModel, target)
    assert.equal(row.apiKey, 'fixture')
    if (row.description !== original[0].description) changed.description++
    if (other.defaultModel !== original[1].defaultModel) changed.provider++
    if (local.defaultModel !== original[2].defaultModel) changed.suffix++
  }
  console.log('八个旧 ID 的非目标变更数', changed)
  if (Object.values(changed).some(Boolean)) process.exitCode = 1
}

/** 对启动函数替换数据库调用，只捕获探测语句，真实写操作限于本轮的临时表。 */
function captureChecks(name, result) {
  const startup = readFileSync(new URL('./dev/start-fullstack.sh', import.meta.url), 'utf8')
  const code = startup.match(new RegExp('^' + name + '\\(\\) \\{\\n[\\s\\S]*?^\\}', 'm'))?.[0]
  assert.ok(code)
  return execFileSync('/bin/bash', ['-eu', '-c', [code,
    'ROOT_DIR="$PWD"; LIKEADMIN_DIR=backend/likeadmin-go; DB_NAME=qa_seed; MYSQL_ROOT_PASSWORD=fixture; exec 3>&1',
    'FORCE_TOOLS_MENU_SYNC=0; node() { exit 1; }; log_info() { :; }',
    'compose_cmd() { printf "%s\\n" "${!#}" >&3; echo "' + result + '"; }',
    name
  ].join('\n')], { encoding: 'utf8' }).trim().split('\n')
}

const markers = ['', '?', '??', '???', '????', '�', '？', '?x=中文&y=?', '🧩', '🌿?a=b']
const damaged = new Set(['???', '????', '�'])

/** 验证问号、替代符和四字节字符在各类字段的识别结果。 */
function verifySeedDetection(query) {
  const sqlChecks = captureChecks('repair_garbled_seed_data', '0')
  assert.equal(sqlChecks.length, 3)
  for (const stmt of sqlChecks) assert.match(stmt, /^SELECT COUNT\(\*\) FROM [^;]+;$/)
  const plan = ['CREATE DATABASE qa_seed CHARACTER SET utf8mb4; USE qa_seed;', schema,
    "INSERT INTO la_system_auth_menu(menu_name) VALUES ('');",
    "INSERT INTO la_system_auth_role(name) VALUES ('');",
    "INSERT INTO la_system_config(type,name,value) VALUES ('website','url',''),('other','url','???');"]
  const expected = []
  for (const marks of markers) {
    const value = "'https://example.invalid/" + marks + "v=1'"
    const hit = Number(damaged.has(marks))
    plan.push('UPDATE la_system_auth_menu SET menu_name=' + value + ';',
      'UPDATE la_system_auth_role SET name=' + value + ', remark="";',
      'UPDATE la_system_config SET value=' + value + " WHERE type='website';", ...sqlChecks,
      'UPDATE la_system_auth_role SET remark=name, name="";', sqlChecks[1])
    expected.push(hit, hit, hit, hit)
  }
  const actual = query(plan.join('\n')).trim().split('\n').map(Number)
  assert.deepEqual(actual, expected, '菜单、角色、官网字段或角色备注的乱码判断与约定不符')
  console.log('启动脚本的', markers.length, '种输入和 4 个字段验证通过')
}

/** 枚举缺行、空值与重复记录，目录是否需要补齐只由官网分组的最后一行决定。 */
function verifyCatalogDecision(query) {
  const checks = captureChecks('sync_frontend_tool_menus', '0')
  assert.equal(checks.length, 1)
  assert.match(checks[0], /^SELECT COALESCE\(\(SELECT [^;]+;$/)
  const values = ['NULL', "''", "'   '", "'[]'", "' [] '", "'已维护'"]
  const plan = ['USE qa_seed;', "INSERT INTO la_system_config(type,name,value) VALUES ('other','toolsCategoryTree','已维护');", checks[0]]
  const expected = [1]
  for (const first of values) for (const last of values) {
    plan.push(`INSERT INTO la_system_config(type,name,value) VALUES ('website','toolsCategoryTree',${first}),('website','toolsCategoryTree',${last});`, checks[0])
    expected.push(Number(last !== "'已维护'"))
  }
  assert.deepEqual(query(plan.join('\n')).trim().split('\n').map(Number), expected)
  console.log('工具目录缺行及重复行的 37 组探测通过')
}

/** 在一列需要修复而另一列仍合法时检查真实写入集。不能只验证探测逻辑或重复执行后的稳定性。 */
function verifySeedRepairs(query) {
  const seed = sql('patches/20260326_fix_garbled_seed_zhcn.sql')
  const plan = ['USE qa_seed;',
    "UPDATE la_system_auth_menu SET menu_type='C', paths='workbench';",
    'UPDATE la_system_auth_role SET id=1;',
    'INSERT INTO la_system_auth_dept(id) VALUES (1);',
    'INSERT INTO la_notice_setting(id) VALUES (1);',
    "INSERT INTO la_system_config(type,name,value) VALUES ('website','toolsHotTools','" + sidebarValue(0) + "');"]
  const expected = []
  for (const first of markers) for (const second of markers) {
    const name = '名称' + first
    const memo = '备注' + second
    plan.push(
      `UPDATE la_system_auth_menu SET menu_name='${name}';`,
      `UPDATE la_system_auth_dept SET name='${memo}';`,
      `UPDATE la_system_auth_role SET name='${name}', remark='${memo}';`,
      `UPDATE la_notice_setting SET name='${name}', remarks='${memo}';`, seed,
      'SELECT menu_name FROM la_system_auth_menu; SELECT name FROM la_system_auth_dept;',
      'SELECT name,remark FROM la_system_auth_role; SELECT name,remarks FROM la_notice_setting;')
    expected.push(damaged.has(first) ? '工作台' : name, damaged.has(second) ? '默认部门' : memo,
      [damaged.has(first) ? '审核员' : name, damaged.has(second) ? '审核数据' : memo].join('\t'),
      [damaged.has(first) ? '登录验证码' : name, damaged.has(second) ? '用户手机号码登录时发送' : memo].join('\t'))
  }
  plan.push('SET @now_ts=123;', buildConfigUpsertSql('toolsHotTools', '["不应出现"]', false, true),
    "SELECT value FROM la_system_config WHERE name='toolsHotTools';")
  expected.push(sidebarValue(0))
  assert.deepEqual(query(plan.join('\n')).trim().split('\n'), expected)
  console.log('名称和备注', markers.length ** 2, '组交叉修复及自定义热门链接验证通过')
}

/** 复核重复行不会掩盖缺项，同名健康记录的值与时间不变，并按渠道保留已有抠图配置。 */
function verifySidebarAndMatting(query) {
  const checks = captureChecks('sync_sidebar_menu_defaults_patch', '5 0')
  assert.equal(checks.length, 1)
  assert.match(checks[0], /^SELECT COUNT\(DISTINCT name\)[^;]+;$/)
  const sidebar = sql('patches/20260404_sync_frontend_sidebar_menu_defaults.sql')
  const matting = sql('upgrade/20260726_matting_api_provider.sql')
  const rows = ['USE qa_seed;']
  for (const [index, key] of sidebarNames.slice(0, 4).entries()) {
    rows.push(`INSERT INTO la_system_config(type,name,value,update_time) VALUES ('website','${key}','${sidebarValue(index)}',42);`)
  }
  const providers = JSON.stringify([
    { provider: 'koukoutu', label: '我的渠道', description: '保留', apiUrl: 'https://example.invalid/?name=1' },
    { provider: 'aliyun', label: '???', extra: [0, false], apiKey: 'fixture' }
  ])
  rows.push("INSERT INTO la_system_config(type,name,value) VALUES ('website','toolsSidebarRecommend','???')," +
    "('website','toolsSidebarBottomLinks','�'),('ai_model','matting_provider_configs','" + providers + "');",
    "INSERT INTO la_system_auth_menu(menu_type,paths,menu_name) VALUES ('C','ai_model','我的菜单'),('C','ai_model','AI抠图模型');", checks[0])
  const snapshot = [checks[0], "SELECT name,value,update_time FROM la_system_config WHERE name LIKE 'toolsSidebar%' ORDER BY id;",
    "SELECT value FROM la_system_config WHERE name='matting_provider_configs';",
    "SELECT menu_name FROM la_system_auth_menu WHERE paths='ai_model' ORDER BY id;"]
  for (let i = 0; i < 2; i++) rows.push(sidebar, matting, ...snapshot)
  const [counts, ...results] = query(rows.join('\n')).trim().split('\n')
  assert.equal(counts, '4\t2')
  assert.equal(results.length, 20)
  const first = results.slice(0, 10)
  assert.deepEqual(results.slice(10), first)
  assert.equal(first[0], '5\t0')
  for (let i = 0; i < 4; i++) assert.equal(first[1 + i], [sidebarNames[i], sidebarValue(i), 42].join('\t'))
  for (const line of first.slice(5, 7)) assert.ok(JSON.parse(line.split('\t')[1]).length > 0)
  assert.deepEqual(first.slice(7), [providers, '我的菜单', 'AI抠图 API'])
  const empty = query(['USE qa_seed;', "UPDATE la_system_config SET type='other' WHERE type='ai_model';",
    matting, matting, "SELECT value FROM la_system_config WHERE type='ai_model' AND name='matting_provider_configs';"].join('\n'))
  assert.deepEqual(JSON.parse(empty).map(row => row.provider), ['aliyun', 'koukoutu'])
  console.log('侧栏重复、缺失、乱码、有效行和抠图渠道保留及补缺验证通过')
}

/** 仅使用已安装的官方镜像。禁用网络和持久卷，所有 SQL 仅传给本次创建的容器。 */
async function audit(image) {
  assert.ok(['mysql:5.6.51', 'mysql:8.0'].includes(image))
  const id = execFileSync('docker', ['run', '--pull=never', '--rm', '-d', '--network=none',
    '--tmpfs', '/var/lib/mysql', '-e', 'MYSQL_ALLOW_EMPTY_PASSWORD=yes', image], { encoding: 'utf8' }).trim()
  assert.match(id, /^[0-9a-f]{64}$/)
  /** 将输入通过容器标准输入传给本地 MySQL 客户端，只开放容器内部回环连接。 */
  const query = input => execFileSync('docker', ['exec', '-i', id, 'mysql', '-h127.0.0.1', '-uroot',
    '--default-character-set=utf8mb4', '--batch', '--raw', '--skip-column-names'],
  { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 45000 })
  try {
    for (let i = 0; ; i++) {
      try { console.log('MySQL', query('SELECT VERSION();').trim()); break } catch (error) {
        if (i >= 60) throw error
        await delay(1000)
      }
    }
    verifyModels(query)
    if (process.argv.includes('--models-only')) return
    verifySeedDetection(query)
    verifyCatalogDecision(query)
    verifySeedRepairs(query)
    verifySidebarAndMatting(query)
    for (let mask = 0; mask < 32; mask++) {
      try { verify(query([setup(mask), ...Array(3).fill(patches + '\n' + snapshot)].join('\n')), mask) }
      catch (error) { console.error(image, mask); throw error }
    }
    console.log(image, '32 种初始状态各执行三次通过')
  } finally { execFileSync('docker', ['stop', id], { stdio: 'ignore' }) }
}

for (const image of ['mysql:5.6.51', 'mysql:8.0']) await audit(image)
