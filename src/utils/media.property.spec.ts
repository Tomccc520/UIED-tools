// @vitest-environment node
/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { getPdfVisiblePageBox } from './pdf'
import { parsePdfPageRanges } from './pdfPageRanges'
import { getPdfPageNumberPlacement } from './pdfPageNumberLayout'
import { getPdfWatermarkPositions } from './pdfWatermarkLayout'
import { calculateNinePatchSliceAxis } from './ninePatch'
import { createGifUniformPalette, appendGifTimelineFrame, splitGifTimelineDelays, type GifTimelineFrame } from './gifCompression'
import { audioBufferToWav } from '@/components/Tools/Video/VideoToAudio/audioBufferToWav'
import { parseVideoCompressFileName } from '@/services/videoCompress'

describe('PDF 范围与可见区域的属性', () => {
  it('页码在闭区间内逐页出现，混合中英文逗号时按输入保序，非法端点不截断', () => {
    for (let pages = 1; pages <= 20; pages++) {
      for (let start = 0; start <= pages + 1; start++) for (let end = 0; end <= pages + 1; end++) {
        const value = '1，' + start + ' - ' + end + ',' + pages
        if (start < 1 || end > pages || start > end) {
          expect(() => parsePdfPageRanges(value, pages)).toThrow()
        } else {
          const group = Array.from({ length: pages }, (_, i) => i + 1).slice(start - 1, end)
          expect(parsePdfPageRanges(value, pages)).toEqual([[1], group, [pages]])
        }
      }
    }
  })

  it('裁剪与媒体框相交时只使用可见部分，不相交时按 PDF.js 规则回退，页码四角旋转后仍在可见框内', async () => {
    const pdf = await PDFDocument.create()
    const page = pdf.addPage([240, 180])
    const metrics = { width: 12, ascent: 8, descent: 2 }
    for (const x of [-270, -40, 0, 55, 200, 240]) for (const y of [-55, 0, 44, 180]) {
      page.setCropBox(x, y, 160, 120)
      const box = getPdfVisiblePageBox(page)
      const xs = Array.from({ length: 240 }, (_, i) => i).filter(i => i >= x && i < x + 160)
      const ys = Array.from({ length: 180 }, (_, i) => i).filter(i => i >= y && i < y + 120)
      expect(box).toEqual(xs.length && ys.length
        ? { x: xs[0], y: ys[0], width: xs.length, height: ys.length } : page.getMediaBox())
      for (const angle of [-450, -180, 0, 90, 180, 270, 360, 450]) {
        for (const side of ['top', 'bottom']) for (const align of ['Left', 'Center', 'Right']) for (const margin of [0, 7, 500]) {
          const pos = getPdfPageNumberPlacement(box, angle, side + align, margin, metrics)
          const radians = pos.angle * Math.PI / 180
          const cos = Math.round(Math.cos(radians))
          const sin = Math.round(Math.sin(radians))
          expect((pos.angle - angle) % 360 === 0).toBe(true)
          for (const dx of [0, metrics.width]) for (const dy of [-metrics.descent, metrics.ascent]) {
            const px = pos.x + dx * cos - dy * sin - box.x
            const py = pos.y + dx * sin + dy * cos - box.y
            if (px < 0 || py < 0 || px > box.width || py > box.height) {
              throw Error(JSON.stringify({ box, pos, px, py, angle, side, align, margin }))
            }
          }
        }
      }
    }
  })

  it('各角度水印中心成对关于页面中心对称，页面缩放不影响单枚水印中心比例', () => {
    for (const width of [1, 119, 515]) for (const height of [1, 190, 726]) {
      for (let rotate = -180; rotate <= 180; rotate += 15) for (const layout of ['center', 'tile'] as const) {
        const points = getPdfWatermarkPositions(width, height, 109, { size: 16, rotate, layout })
        expect(points.length).toBeGreaterThan(0)
        if (layout === 'center') expect(points).toEqual([{ x: width / 2, y: height / 2 }])
        for (const [i, p] of points.entries()) {
          const q = points[points.length - i - 1]
          expect(p.x + q.x).toBeCloseTo(width, 8)
          expect(p.y + q.y).toBeCloseTo(height, 8)
          expect(p.x > 0 && p.y > 0 && p.x < width && p.y < height).toBe(true)
        }
      }
    }
  })
})

describe('媒体文件结构与时序的属性', () => {
  it('九宫格任意合法、反向和越界区间都覆盖完整像素轴，无负数且固定端可容纳时不缩放', () => {
    for (let n = 1; n <= 16; n++) for (let m = 1; m <= 16; m++) {
      for (let start = -1; start <= n; start++) for (let end = -1; end <= n; end++) {
        const { source, target } = calculateNinePatchSliceAxis(n, { start, end }, m)
        if (source[1] < 1 || source[0] + source[1] + source[2] !== n ||
          target[0] + target[1] + target[2] !== m ||
          [...source, ...target].some(i => !Number.isInteger(i) || i < 0) ||
          (m >= source[0] + source[2] && (target[0] !== source[0] || target[2] !== source[2]))) {
          throw Error(JSON.stringify({ n, m, start, end, source, target }))
        }
      }
    }
  })

  it('GIF 调色板在 8 到 256 色之间，受上限约束，RGB 三元组不重复且覆盖黑白两端', () => {
    for (let max = 8; max <= 256; max++) {
      const colors = createGifUniformPalette(max)
      const triples = Array.from({ length: colors.length / 3 }, (_, i) => colors.slice(i * 3, i * 3 + 3).join(','))
      expect(colors.length).toBe(3 * 2 ** Math.floor(Math.log2(max)))
      expect(new Set(triples).size).toBe(triples.length)
      expect(triples[0]).toBe('0,0,0')
      expect(triples[triples.length - 1]).toBe('255,255,255')
    }
  })

  it('首帧保留时任意五次抽帧或合并都不丢时长和最后一张画面，拆分后符合 16 位延迟范围', () => {
    for (let mask = 0; mask < 3 ** 5; mask++) for (const merge of [false, true]) {
      const timeline: GifTimelineFrame[] = []
      const totals = [0, 0]
      let last = 0
      for (let i = 0; i <= 5; i++) {
        const index = i ? Math.floor(mask / 3 ** (i - 1)) % 3 : 0
        const delay = [10, 655350, 100, 655340, 20, 655350][i]
        if (index < 2) last = index
        totals[last] += delay
        appendGifTimelineFrame(timeline, index === 2 ? null : new Uint8ClampedArray([index, 0, 0, 255]), delay, merge)
      }
      const encoded = splitGifTimelineDelays(timeline)
      const actual = [0, 0]
      for (const { pixels, delay } of encoded) actual[pixels[0]] += delay
      expect(actual, String(mask)).toEqual(totals)
      expect(encoded.every(f => f.delay % 10 === 0 && f.delay > 0 && f.delay <= 655350)).toBe(true)
      expect(encoded[encoded.length - 1].pixels[0]).toBe(last)
    }
  })

  it('WAV 对每个通道逐样本交错写入，即使短于 44 个采样也不截掉文件尾部', async () => {
    for (let n = 1; n <= 65; n++) for (let c = 1; c <= 4; c++) {
      const data = Array.from({ length: c }, (_, ch) => Float32Array.from({ length: n }, (_, i) => ((i * 5 + ch) % 21 - 10) / 8))
      const wav = audioBufferToWav({ length: n, sampleRate: 48000, numberOfChannels: c, getChannelData: (i: number) => data[i] } as AudioBuffer)
      const view = new DataView(await wav.arrayBuffer())
      expect([wav.size, view.getUint32(4, true), view.getUint32(40, true), view.getUint16(22, true)])
        .toEqual([44 + n * c * 2, 36 + n * c * 2, n * c * 2, c])
      for (let i = 0; i < n * c; i++) {
        const value = data[i % c][Math.floor(i / c)]
        const sample = view.getInt16(44 + i * 2, true)
        const actual = sample / (sample < 0 ? 32768 : 32767)
        if (Math.abs(actual - Math.min(1, Math.max(-1, value))) > 1 / 32767) throw Error(JSON.stringify({ n, c, i, value, actual }))
      }
    }
  })

  it('视频下载 UTF-8 扩展名优先于普通参数，兼容加号、分号、引号和损坏的编码', () => {
    const words = ['试验', 'a+b', '100%', ';', 'x"y', '🌔', ' ', "'", 'e\u0301']
    for (const a of words) for (const b of words) {
      const name = a + b + '.mp4'
      const normal = 'filename="' + name.replace(/"/g, '\\"') + '"'
      const encoded = "filename*=UTF-8'zh-CN'" + encodeURIComponent(name)
      for (const header of [[normal, "filename*=UTF-8''%Z"], ['filename=old.mp4', encoded], [encoded, 'filename=old.mp4']]) {
        expect(parseVideoCompressFileName('attachment; ' + header.join('; '), 'err.mp4')).toBe(name)
      }
    }
  })
})
