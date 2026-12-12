import { afterEach, describe, expect, it, vi } from 'vitest'
import { requestMattingImage } from './matting'

const input = new File(['test'], 'input.png', { type: 'image/png' })
const options = { provider: 'koukoutu' as const }

afterEach(() => vi.unstubAllGlobals())

describe('抠图接口产物校验', () => {
  it('将 HTTP 200 的业务 404 识别为服务未接通', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ code: 404, msg: '请求接口不存在' }),
      { headers: { 'Content-Type': 'application/json' } }
    )))
    await expect(requestMattingImage(input, options)).rejects.toThrow('抠图服务暂未接通')
  })

  it.each([
    ['text/html', '<html>proxy error</html>'],
    ['image/png', '<html>invalid png payload returned by upstream</html>']
  ])('拒绝 %s 的无效图片响应', async (mime, body) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, {
      headers: { 'Content-Type': mime }
    })))
    await expect(requestMattingImage(input, options)).rejects.toThrow('未返回有效图片')
  })

  it('返回正确的 PNG 图片', async () => {
    const bytes = Uint8Array.from(
      atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+fkgUAAAAASUVORK5CYII='),
      char => char.charCodeAt(0)
    )
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(bytes, {
      headers: { 'Content-Type': 'image/png' }
    })))
    const result = await requestMattingImage(input, options)
    expect(result.type).toBe('image/png')
    expect(result.size).toBe(bytes.length)
  })
})

it('属性｜两个渠道只有在 HTTP 成功、MIME 正确且 PNG 签名完整时才接受图片', async () => {
  const bytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+fkgUAAAAASUVORK5CYII='), c => c.charCodeAt(0))
  for (const provider of ['aliyun', 'koukoutu'] as const) for (const status of [200, 404, 502]) {
    for (const mime of ['image/png', 'image/jpeg', 'text/html']) for (let index = -1; index < 8; index++) {
      const body = bytes.slice()
      if (index >= 0) body[index] ^= 1
      vi.stubGlobal('fetch', async () => new Response(body, { status, headers: { 'Content-Type': mime } }))
      const result = requestMattingImage(input, { provider })
      if (status === 200 && mime === 'image/png' && index < 0) {
        const file = await result
        expect(new Uint8Array(await file.arrayBuffer())).toEqual(bytes)
      } else {
        await expect(result).rejects.toThrow()
      }
    }
  }
})

it('属性｜提交前、请求中或读取图片期间取消都不交付结果，已取消的文件不能重新发起上传', async () => {
  for (const phase of ['before', 'fetch', 'body']) {
    const token = new AbortController()
    const request = vi.fn(async (_endpoint: string, config: RequestInit) => {
      if (phase === 'fetch') token.abort()
      const response = new Response(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), { headers: { 'Content-Type': 'image/png' } })
      const read = response.blob.bind(response)
      response.blob = async () => {
        if (phase === 'body') token.abort()
        expect(config.signal?.aborted).toBe(true)
        return read()
      }
      return response
    })
    vi.stubGlobal('fetch', request)
    if (phase === 'before') token.abort()
    await expect(requestMattingImage(input, { ...options, signal: token.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(request).toHaveBeenCalledTimes(phase === 'before' ? 0 : 1)
  }
})
