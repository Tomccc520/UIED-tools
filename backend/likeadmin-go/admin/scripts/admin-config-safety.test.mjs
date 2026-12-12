/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-10-21
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
import { computed, reactive, ref } from 'vue'
import { buildAppendToolPolicyRules } from '../src/views/setting/website/composables/tool-catalog-domain.ts'

const viewUrl = new URL('../src/views/setting/website/', import.meta.url)

/** 读取真实页面脚本，测试实际提交逻辑而非另写一份实现。 */
const readPageScript = (file) => {
    const source = fs.readFileSync(new URL(file, viewUrl), 'utf8')
    return source.match(/<script\b[^>]*>([\s\S]*?)<\/script>/)[1]
}

/** 移除模块导入后编译真实 TypeScript，依赖由可控接口和 Vue 响应式能力注入。 */
const executeScript = (source, bindings, exposed) => {
    const parsed = ts.createSourceFile('subject.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
    const script = parsed.statements.filter((statement) => !ts.isImportDeclaration(statement))
        .map((statement) => statement.getText(parsed)).join('\n')
    const compiled = ts.transpileModule(script + '\nthis.subject = {' + exposed.join(', ') + '};', {
        compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS }
    }).outputText
    const context = vm.createContext({ exports: {}, computed, reactive, ref, ...bindings })
    vm.runInContext(compiled, context)
    return context.subject
}

/** 编译现有配置组合式函数，保留真实的加载、提交和重复请求保护。 */
const readComposable = (file, name, feedback) => executeScript(
    fs.readFileSync(new URL('../src/composables/' + file, import.meta.url), 'utf8'), { feedback }, [name]
)[name]

/** 构造仅替换网络与消息边界的榜单配置页，不发送真实请求或写数据库。 */
const createRankingPage = () => {
    const calls = { read: 0, saves: [], success: [], errors: [], confirm: 0 }
    const feedback = {
        msgSuccess: (message) => calls.success.push(message),
        msgError: (message) => calls.errors.push(message),
        confirm: async () => { calls.confirm++ }
    }
    const io = {
        read: async () => ({ enabled: 0, pageTitle: '实际已保存的榜单', pageDescription: '真实说明', defaultPeriod: 'month', pageLimit: 7, showOnSidebar: 0, sidebarTitle: '实际侧栏', sidebarPeriod: 'day' }),
        save: async () => {}
    }
    const page = executeScript(readPageScript('tool_ranking_config.vue'), {
        feedback,
        useRouter: () => ({ push() {} }),
        useAppStore: () => ({ getConfig: async () => {} }),
        useOperateSubmit: readComposable('use-operate-submit.ts', 'useOperateSubmit', feedback),
        useConfigLoad: readComposable('use-config-load.ts', 'useConfigLoad', feedback),
        getToolRankingConfigDetail: async () => { calls.read++; return io.read() },
        saveToolRankingConfigDetail: async (payload) => { calls.saves.push({ ...payload }); await io.save() },
        onMounted: () => {},
        onBeforeRouteLeave: () => {}
    }, ['loadData', 'reloadRankingConfig', 'handleSubmit', 'formData', 'hasUnsavedChanges'])
    return { page, io, calls, feedback }
}

/** 创建可手动完成的请求，用于确认处理中重复操作不会越过保存门禁。 */
const deferred = () => {
    let resolve
    let reject
    const promise = new Promise((yes, no) => { resolve = yes; reject = no })
    return { promise, resolve, reject }
}

test('仅新增同步保留免费工具的 0 分，并保持已有工具规则原样', () => {
    const existing = [{ toolKey: 'existing', consumePoints: 5, memberFree: 0, status: 1, sort: 3 }]
    const actual = buildAppendToolPolicyRules([
        { toolKey: 'existing', consumePoints: 0 },
        { toolKey: 'free', name: '免费工具', consumePoints: 0, memberFree: 1, status: 1 },
        { toolKey: 'paid', consumePoints: 3 },
        { toolKey: 'missing' }
    ], existing)
    assert.equal(JSON.stringify(actual[0]), JSON.stringify(existing[0]))
    assert.deepEqual(Array.from(actual, (item) => item.consumePoints), [5, 0, 3, 1])
    assert.equal(existing.length, 1)
})

test('首次读取失败后保存不会发送默认配置；重试成功后按真实配置保存', async () => {
    const { page, io, calls } = createRankingPage()
    const successfulRead = io.read
    io.read = async () => { throw Error('模拟加载失败') }
    await page.loadData()
    await page.handleSubmit()
    assert.equal(calls.saves.length, 0)
    io.read = successfulRead
    await page.loadData()
    await page.handleSubmit()
    assert.equal(calls.saves.length, 1)
    assert.equal(calls.saves[0].enabled, 0)
    assert.equal(calls.saves[0].pageTitle, '实际已保存的榜单')
    assert.equal(calls.saves[0].pageLimit, 7)
    assert.equal(calls.saves[0].showOnSidebar, 0)
})

test('读取进行中不重复读取，也不允许提前保存', async () => {
    const { page, io, calls } = createRankingPage()
    const pending = deferred()
    io.read = () => pending.promise
    const firstLoad = page.loadData()
    const repeatedLoad = page.loadData()
    try {
        await page.handleSubmit()
        assert.equal(calls.read, 1)
        assert.equal(calls.saves.length, 0)
    } finally {
        pending.resolve({ pageTitle: '读取完成' })
        await Promise.all([firstLoad, repeatedLoad])
    }
})

test('重新读取失败保留编辑，禁止用旧表单继续覆盖；重试后恢复', async () => {
    const { page, io, calls } = createRankingPage()
    await page.loadData()
    page.formData.pageTitle = '尚未保存的编辑'
    const successfulRead = io.read
    io.read = async () => { throw Error('模拟重新加载失败') }
    await page.loadData()
    assert.equal(page.formData.pageTitle, '尚未保存的编辑')
    await page.handleSubmit()
    assert.equal(calls.saves.length, 0)
    io.read = successfulRead
    await page.loadData()
    await page.handleSubmit()
    assert.equal(calls.saves.length, 1)
})

test('保存进行中不重复提交或重读覆盖当前编辑', async () => {
    const { page, io, calls } = createRankingPage()
    await page.loadData()
    const pending = deferred()
    io.save = () => pending.promise
    const firstSave = page.handleSubmit()
    await page.handleSubmit()
    await page.loadData()
    assert.equal(calls.saves.length, 1)
    assert.equal(calls.read, 1)
    pending.resolve()
    await firstSave
})

test('保存接口失败保留编辑且不报成功，重试使用原编辑内容', async () => {
    const { page, io, calls } = createRankingPage()
    await page.loadData()
    page.formData.pageTitle = '等待保存的标题'
    io.save = async () => { throw Error('模拟保存失败') }
    await page.handleSubmit()
    assert.equal(calls.success.length, 0)
    assert.equal(page.formData.pageTitle, '等待保存的标题')
    assert.equal(calls.errors.length, 1)
    io.save = async () => {}
    await page.handleSubmit()
    assert.equal(calls.saves[1].pageTitle, '等待保存的标题')
    assert.equal(calls.success.length, 1)
})

test('取消重新加载不会丢失未保存编辑，确认后才读取最新配置', async () => {
    const { page, calls, feedback } = createRankingPage()
    await page.loadData()
    page.formData.pageTitle = '尚未保存的标题'
    feedback.confirm = async () => { calls.confirm++; throw Error('用户取消') }
    await page.reloadRankingConfig()
    assert.equal(calls.read, 1)
    assert.equal(page.formData.pageTitle, '尚未保存的标题')
    feedback.confirm = async () => { calls.confirm++ }
    await page.reloadRankingConfig()
    assert.equal(calls.read, 2)
    assert.equal(calls.confirm, 2)
    assert.equal(page.formData.pageTitle, '实际已保存的榜单')
})


test('热榜读取到残缺对象不能放行保存或覆盖既有草稿', async () => {
    const { page, io, calls } = createRankingPage()
    await page.loadData()
    page.formData.pageTitle = '保留的草稿'
    io.read = async () => ({ enabled: 1 })
    assert.equal(await page.loadData(), false)
    await page.handleSubmit()
    assert.equal(calls.saves.length, 0)
    assert.equal(page.formData.pageTitle, '保留的草稿')
})

test('热榜保存只确认已发送的字段，保存期间新草稿继续提示并可再次保存', async () => {
    const { page, io, calls } = createRankingPage()
    await page.loadData()
    page.formData.pageTitle = '第一版'
    const pending = deferred()
    io.save = () => pending.promise
    const first = page.handleSubmit()
    page.formData.pageTitle = '第二版'
    pending.resolve()
    await first
    assert.equal(calls.saves[0].pageTitle, '第一版')
    assert.equal(page.hasUnsavedChanges.value, true)
    await page.handleSubmit()
    assert.equal(calls.saves[1].pageTitle, '第二版')
    assert.equal(page.hasUnsavedChanges.value, false)
})

test('属性｜任意四条种子按键只追加一次，已有规则不变，首次出现的零值与停用状态保留，再同步幂等', () => {
    const keys = ['', 'existing', 'first', 'second']
    for (let code = 0; code < keys.length ** 4; code++) {
        const seeds = Array.from({ length: 4 }, (_, i) => Object.freeze({
            toolKey: keys[Math.floor(code / keys.length ** i) % keys.length],
            name: '工具' + i, memberFree: i % 2, status: i % 2, consumePoints: i
        }))
        const existing = [Object.freeze({ toolKey: 'existing', status: 0, consumePoints: 42, sort: 5 })]
        const result = buildAppendToolPolicyRules(seeds, existing)
        const expected = [...new Set(['existing', ...seeds.map(row => row.toolKey).filter(Boolean)])]
        assert.deepEqual(result.map(row => row.toolKey), expected, JSON.stringify(seeds))
        assert.deepEqual(result[0], existing[0])
        for (const row of result.slice(1)) {
            const seed = seeds.find(item => item.toolKey === row.toolKey)
            for (const field of ['name', 'consumePoints', 'memberFree', 'status']) assert.equal(row[field], seed[field])
        }
        assert.deepEqual(buildAppendToolPolicyRules(seeds, result), result)
    }
})

test('属性｜保存成败、连续编辑和重复操作的所有组合都只确认送出的快照', async () => {
    for (const fail of [false, true]) for (const edits of [0, 1, 3]) for (const repeated of [0, 1, 4]) {
        const { page, io, calls } = createRankingPage()
        await page.loadData()
        const pending = deferred()
        io.save = () => pending.promise
        page.formData.pageTitle = '草稿0'
        const first = page.handleSubmit()
        for (let i = 1; i <= edits; i++) page.formData.pageTitle = '草稿' + i
        for (let i = 0; i < repeated; i++) {
            await page.handleSubmit()
            await page.loadData()
        }
        if (fail) pending.reject(Error('模拟网络故障'))
        else pending.resolve()
        await first
        assert.deepEqual(calls.saves.map(item => item.pageTitle), ['草稿0'])
        assert.equal(calls.read, 1)
        assert.equal(calls.success.length, fail ? 0 : 1)
        assert.equal(page.hasUnsavedChanges.value, fail || edits > 0)
        assert.equal(page.formData.pageTitle, '草稿' + edits)
        if (fail || edits > 0) {
            io.save = async () => {}
            await page.handleSubmit()
            assert.equal(calls.saves[1].pageTitle, '草稿' + edits)
            assert.equal(page.hasUnsavedChanges.value, false)
        }
    }
})
