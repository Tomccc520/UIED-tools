/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import { performance } from 'node:perf_hooks'
import assert from 'node:assert/strict'
import { createImageArchiveNames } from '../src/utils/imageCompressionArchive.ts'
import { createConvertedImageNames } from '../src/utils/imageFormatConversion.ts'

/** 对两种批量命名分别测量普通文件和大量同名冲突，断言没有文件被覆盖。 */
function benchmark(task, files) {
  const samples = []
  for (let run = 0; run < 11; run++) {
    const start = performance.now()
    const names = task(files)
    const elapsed = performance.now() - start
    assert.equal(new Set(names.map(name => name.toLowerCase())).size, files.length)
    if (run >= 2) samples.push(elapsed)
  }
  return samples.sort((a, b) => a - b)[4].toFixed(4)
}

for (const [count, distinct] of [[30, 30], [30, 1], [1000, 1000], [1000, 1], [2000, 1]]) {
  const files = Array.from({ length: count }, (_, i) => ({ name: 'photo-' + i % distinct + '.jpg', format: 'png' }))
  console.log({ count, distinct, archiveMs: benchmark(createImageArchiveNames, files), convertedMs: benchmark(createConvertedImageNames, files) })
}
