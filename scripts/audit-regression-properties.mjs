/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const guide = 'docs/regression-properties-3.0.7.md'
const pattern = '(修[复正补]|纠正|补救|fix|bug|错误|回归|防止|避免|异常|失效|失败|兼容|不生效|不显示|重复|防双扣|越权|丢失|溢出|解决|崩溃|错位|失真|故障|损坏|无效|乱码|误判|白屏|越界|截断|闪退|报错|改正|校正)'

/** 仅读取当前分支可达的本地历史，不抓取远端，不查看工作区以外的仓库。 */
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', cwd: root }).trim()
assert.equal(git('rev-parse', '--is-shallow-repository'), 'false', '浅克隆无法核对完整历史')
const history = git('log', '--no-merges', '--format=%H %s', '-i', '-E', '--grep=' + pattern).split('\n').filter(Boolean)
const candidates = new Map(history.map(row => [row.slice(0, 8), row.slice(41)]))
assert.equal(history.length, candidates.size, '历史提交短哈希冲突，请延长标识')
const counts = new Map(['属性', '部分', '场景', '资料'].map(kind => [kind, 0]))
const seen = new Set()

/** 校验清单每行对应的真实提交与证据文件；文件存在不能证明断言足够或测试已运行。 */
for (const line of readFileSync(resolve(root, guide), 'utf8').split('\n')) {
  if (!/^\| [a-f0-9]{8}\b/.test(line)) continue
  const columns = line.split('|').slice(1, -1).map(cell => cell.trim())
  assert.equal(columns.length, 4, line)
  const [ids, kind, statement, evidence] = columns
  assert.ok(counts.has(kind) && statement, line)
  const files = evidence.split(/\s+/)
  for (const file of files) {
    assert.match(file, /^(?:src|docs|backend|scripts)\/[\w./-]+$/, line)
    assert.ok(!file.includes('..') && statSync(resolve(root, file)).isFile(), file)
  }
  if (kind !== '资料') {
    assert.ok(files.some(file => /(?:\.spec\.ts|_test\.go|\.test\.mjs|scripts\/(?:smoke-|check-|audit-))/.test(file)), line)
  }
  for (const id of ids.split(' ')) {
    assert.ok(candidates.has(id), '候选历史不存在 ' + id)
    assert.ok(!seen.has(id), '重复映射 ' + id)
    seen.add(id)
    counts.set(kind, counts.get(kind) + 1)
  }
}
const missing = [...candidates].filter(([hash]) => !seen.has(hash))
console.log({ candidates: history.length, mapped: seen.size, ...Object.fromEntries(counts), missing })
if (missing.length || !seen.size || (process.argv.includes('--strict') && (counts.get('场景') || counts.get('部分')))) {
  process.exitCode = 1
}
