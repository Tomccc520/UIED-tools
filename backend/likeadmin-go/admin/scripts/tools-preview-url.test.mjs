/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-10-25
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import ts from 'typescript'

const source = fs.readFileSync(new URL('../src/views/setting/website/composables/use-preview-url.ts', import.meta.url), 'utf8')

/** 按指定运行环境加载真实预览函数，隔离浏览器全局和 Vite 环境变量，不改写业务逻辑。 */
const loadResolver = async ({ origin = 'http://localhost:5180', development = true, previewUrl = '' } = {}) => {
    const location = new URL('/admin/official_site/tools_catalog', origin)
    const runtimeSource = source
        .replace(/import\.meta\.env/g, JSON.stringify({ DEV: development, VITE_TOOLS_PREVIEW_URL: previewUrl }))
        .replace(/window\.location/g, JSON.stringify({
            origin: location.origin, hostname: location.hostname, port: location.port,
            protocol: location.protocol, href: location.href
        }))
    const compiled = ts.transpileModule(runtimeSource, {
        compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext }
    }).outputText
    return (await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)).resolveToolsPreviewUrl
}

test('开发后台默认预览切到 5179，并保留工具路径、查询与锚点', async () => {
    const resolve = await loadResolver()
    assert.equal(resolve({}), 'http://localhost:5179/?_uied_preview=1')
    assert.equal(resolve('/tools/ai/deepseek?mode=chat#input'), 'http://localhost:5179/tools/ai/deepseek?mode=chat&_uied_preview=1#input')
    assert.equal(resolve({}, '/tools/ai/deepseek?mode=chat#input'), 'http://localhost:5179/tools/ai/deepseek?mode=chat&_uied_preview=1#input')
})

test('开发端口回退只匹配本机 5180，不影响其他端口、远端或生产', async () => {
    for (const origin of ['http://127.0.0.1:5180', 'http://[::1]:5180']) {
        const resolve = await loadResolver({ origin })
        assert.equal(new URL(resolve('/tools/qrcode')).port, '5179')
        assert.equal(new URL(resolve('/tools/qrcode')).hostname, new URL(origin).hostname)
    }
    for (const options of [
        { origin: 'http://localhost:5181' },
        { origin: 'http://admin.example.com:5180' },
        { origin: 'http://localhost:5180', development: false }
    ]) {
        const resolve = await loadResolver(options)
        assert.equal(resolve('/tools/qrcode'), `${options.origin}/tools/qrcode?_uied_preview=1`)
    }
})

test('生产后台部署在 admin 子路径时，预览仍从同域主站根路径进入', async () => {
    const resolve = await loadResolver({ origin: 'https://uiedtool.com', development: false })
    assert.equal(resolve({}), 'https://uiedtool.com/?_uied_preview=1')
    assert.equal(resolve({}, '/tools/qrcode?text=hello#preview'), 'https://uiedtool.com/tools/qrcode?text=hello&_uied_preview=1#preview')
})

test('有效环境预览地址优先于后台地址，后台别名和相对部署路径继续可用', async () => {
    const resolve = await loadResolver({ previewUrl: 'https://preview.example.com/app/' })
    assert.equal(resolve({ webUrl: 'https://configured.example.com/' }, 'tools/qrcode?text=hello'), 'https://preview.example.com/app/tools/qrcode?text=hello&_uied_preview=1')
    const configured = await loadResolver()
    for (const key of ['webUrl', 'web_url', 'web']) {
        assert.equal(configured({ [key]: 'https://tools.example.com/' }, '/tools/qrcode'), 'https://tools.example.com/tools/qrcode?_uied_preview=1')
    }
    assert.equal(configured({ webUrl: '/frontend/' }, 'tools/qrcode'), 'http://localhost:5180/frontend/tools/qrcode?_uied_preview=1')
})

test('无效预览配置不能执行危险协议，且仍尝试有效后台配置', async () => {
    const configured = await loadResolver({ previewUrl: 'javascript:alert(1)' })
    assert.equal(configured({ webUrl: 'https://tools.example.com' }, '/tools/qrcode'), 'https://tools.example.com/tools/qrcode?_uied_preview=1')
    const resolve = await loadResolver()
    for (const webUrl of ['javascript:alert(1)', 'data:text/html,x', 'file:///tmp/page', 'https://', 'https://user:pass@tools.example.com/']) {
        assert.equal(resolve({ webUrl }, '/tools/qrcode'), 'http://localhost:5179/tools/qrcode?_uied_preview=1')
    }
    assert.equal(resolve({ webUrl: 'javascript:alert(1)', web_url: 'https://tools.example.com' }), 'https://tools.example.com/?_uied_preview=1')
})

test('预览目标只允许 HTTP 页面，非法目标回到安全主站且保留合法外链', async () => {
    const resolve = await loadResolver()
    for (const path of ['javascript:alert(1)', 'data:text/html,x', 'file:///tmp/page', 'https://']) {
        assert.equal(resolve(path), 'http://localhost:5179/?_uied_preview=1')
    }
    assert.equal(resolve('https://external.example.com/tool?q=one#result'), 'https://external.example.com/tool?q=one#result')
})

test('站点预览保留配置地址已有参数与锚点，只添加一个内部预览标记', async () => {
    const resolve = await loadResolver({ previewUrl: 'https://tools.example.com/?layout=wide#home' })
    assert.equal(resolve({}), 'https://tools.example.com/?layout=wide&_uied_preview=1#home')
    assert.equal(resolve({}, '/tools/qrcode?text=hello&_uied_preview=1#result'), 'https://tools.example.com/tools/qrcode?text=hello&_uied_preview=1#result')
})

test('属性｜环境、域名、端口和子路径组合只对同源页面添加一个预览标记，重复预览结果稳定', async () => {
    for (const local of ['localhost', '127.0.0.1', '[::1]', 'admin.example.org']) {
        for (const port of [5180, 5181]) for (const development of [false, true]) {
            const origin = 'http://' + local + ':' + port
            const resolve = await loadResolver({ origin, development })
            const fallback = development && port === 5180 && local !== 'admin.example.org'
                ? 'http://' + local + ':5179' : origin
            for (const key of ['webUrl', 'web_url', 'web']) {
                for (const [raw, base] of [
                    ['', fallback + '/'], ['/ui/', origin + '/ui/'],
                    ['https://preview.example.org/root', 'https://preview.example.org/root/']
                ]) {
                    const settings = { [key]: raw }
                    for (const path of [
                        'tools/json?q=A%2BB&q=中文#x', '/tools/ai?next=/more?x=1#panel',
                        '/?_uied_preview=0&mode=test&_uied_preview=2', 'https://elsewhere.invalid/page?q=1#top'
                    ]) {
                        const target = new URL(path, base)
                        const actual = new URL(resolve(settings, path))
                        const sameSite = target.origin === new URL(base).origin
                        assert.equal(actual.origin, target.origin)
                        assert.equal(actual.hash, target.hash)
                        assert.equal(actual.pathname, target.pathname)
                        assert.deepEqual(actual.searchParams.getAll('_uied_preview'), sameSite ? ['1'] : [])
                        assert.equal(resolve(settings, actual.href), actual.href)
                        if (!sameSite) assert.equal(actual.href, target.href)
                        actual.searchParams.delete('_uied_preview')
                        target.searchParams.delete('_uied_preview')
                        assert.deepEqual([...actual.searchParams], [...target.searchParams])
                    }
                }
            }
        }
    }
})
