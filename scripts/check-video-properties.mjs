/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launchOfflineBrowser, openOfflinePage, serveBuild } from './lib/offline-browser.mjs'

/** 生成包含首尾颜色标记的横竖屏样片，音轨可选。输入时长以视频帧数确定。 */
function makeVideo(file, { rate, seconds, size, sound }) {
  const marker = "drawbox=w=64:h=64:color=lime:t=fill:enable='lt(t,0.4)'," +
    "drawbox=w=64:h=64:color=magenta:t=fill:enable='gte(t," + (seconds - 0.4) + ")'"
  execFileSync('ffmpeg', [
    '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=' + size + ':rate=' + rate + ',' + marker,
    ...(sound ? ['-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=44100', '-c:a', 'aac'] : []),
    '-t', String(seconds), '-c:v', 'libx264', '-preset', 'ultrafast', '-qp', '6', '-movflags', '+faststart', file
  ])
}

/** 独立解码首尾像素、视频时间戳和音频波形，避免用容器时长或音轨存在掩盖视频截断。 */
function verifyOutput(file, { seconds, size, sound }) {
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_frames',
    '-show_entries', 'stream=codec_type,width,height:frame=media_type,best_effort_timestamp_time', '-of', 'json', file]))
  const video = probe.streams.find(stream => stream.codec_type === 'video')
  assert.equal(video.width + 'x' + video.height, size)
  assert.equal(probe.streams.filter(stream => stream.codec_type === 'audio').length, Number(sound))
  const times = probe.frames.filter(frame => frame.media_type === 'video').map(frame => Number(frame.best_effort_timestamp_time))
  const span = times.at(-1) - times[0]
  assert.ok(Math.abs(span - seconds) < 0.4, '视频首尾时间差 ' + span)
  const decode = ['-v', 'error', '-xerror', '-i', file]
  const frames = execFileSync('ffmpeg', [...decode, '-an', '-vf', 'crop=32:32:16:16,scale=2:2',
    '-fps_mode', 'passthrough', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'])
  assert.equal(frames.length, times.length * 12)
  assert.ok(frames[0] < 60 && frames[1] > 180 && frames[2] < 60, '首帧应为绿色')
  assert.ok(frames.at(-3) > 180 && frames.at(-2) < 60 && frames.at(-1) > 180, '末帧应为品红色')
  if (sound) {
    const pcm = execFileSync('ffmpeg', [...decode, '-vn', '-ac', '1', '-ar', '8000', '-f', 'u8', 'pipe:1'])
    assert.ok(Math.abs(pcm.length / 8000 - seconds) < 0.4, '音轨长度与原片不符')
    for (const chunk of [pcm.subarray(0, 2400), pcm.subarray(-2400)]) {
      assert.ok(chunk.some(value => Math.abs(value - 128) > 3), '首尾不能被替换成静音')
    }
  }
}

/** 只在指定轮次使第一次构造录制器失败，随后由真实 Chrome 完成压缩与下载。 */
async function record(browser, origin, file, config, retry) {
  const page = await openOfflinePage(browser, origin)
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  try {
    await page.addInitScript(fail => {
      window.attempts = 0
      window.MediaRecorder = class extends window.MediaRecorder {
        constructor(stream, options) {
          if (++window.attempts === 1 && fail) throw new Error('模拟录制器首次失败')
          super(stream, options)
        }
      }
    }, retry)
    await page.goto(origin + '/tools/video/compress', { waitUntil: 'domcontentloaded' })
    await page.locator('input[type=file]').setInputFiles(file)
    await page.waitForFunction(() => document.querySelector('.video-preview-panel video')?.videoWidth > 0)
    await page.getByText('浏览器本地', { exact: true }).click()
    await page.getByRole('button', { name: '开始压缩', exact: true }).click()
    const [download] = await Promise.all([
      page.waitForEvent('download'), page.getByRole('button', { name: '下载压缩视频', exact: true }).click()
    ])
    assert.equal(await download.failure(), null)
    assert.equal(await page.evaluate(() => window.attempts), retry ? 2 : 1)
    const output = await download.path()
    const [before, after] = await Promise.all([readFile(file), readFile(output)])
    assert.ok(after.length < before.length || before.equals(after), '尺寸未降低时只能交付原件')
    verifyOutput(output, config)
    assert.deepEqual(errors, [])
    console.log(config.rate, config.seconds, config.size, '声音', config.sound, '重试', retry, before.length, '→', after.length)
    return !before.equals(after)
  } finally { await page.close() }
}

const directory = await mkdtemp(join(tmpdir(), 'uied-video-test-'))
let browser
let server
try {
  browser = await launchOfflineBrowser()
  server = await serveBuild(resolve(process.argv[2] || 'dist'))
  const file = join(directory, 'fixture.mp4')
  const encoded = new Set()
  for (const [rate, seconds, size] of [[12, 1.5, '180x320'], [24, 2.25, '320x180'], [30, 3.1, '320x180']]) {
    for (const sound of [false, true]) {
      const config = { rate, seconds, size, sound }
      makeVideo(file, config)
      verifyOutput(file, config)
      for (const retry of [false, true]) {
        if (await record(browser, server.origin, file, config, retry)) encoded.add([sound, retry].join())
      }
    }
  }
  assert.equal(encoded.size, 4, '每种音频和重试组合至少实际交付一次重新编码的结果')
} finally {
  await browser?.close()
  server?.close()
  await rm(directory, { recursive: true, force: true })
}
