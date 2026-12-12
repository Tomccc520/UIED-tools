// @vitest-environment node
/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import { describe, expect, it } from 'vitest'
import { formatJsonLosslessly, minifyJsonLosslessly, getJsonNumberLiterals } from './losslessJson'
import { prepareJsonSpreadsheet } from '@/components/Tools/JsonToExcel/jsonSpreadsheet'
import { convertIntegerRadix, type IntegerRadix } from './radixConversion'
import { encodeJsonStringContent, decodeJsonStringContent, decodeUnicodeEscapes } from './textEscaping'
import { compressSqlText, formatSqlText } from './sqlFormatting'
import { calculateAgeCalendar, getConstellation } from './ageCalculation'
import { getHolidayCountdown } from './holidayCountdown'
import { createConvertedImageNames, type ImageOutputFormat } from './imageFormatConversion'
import { createImageArchiveEntries, createImageArchiveNames } from './imageCompressionArchive'

/** 按固定种子生成可复现的离散样本；每组属性从自己的种子开始，失败时可独立复跑。 */
function randomBelow(seed: number) {
  return (limit: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor((seed / 2 ** 32) * limit)
  }
}

describe('文件与文本转换属性', () => {
  it('跨格式、分隔符、编号、大小写和组合字符发生碰撞时，名称唯一且失败项不改变成功项编号', () => {
    const draw = randomBelow(94562743)
    const names = ['a.jpg', 'A.JPG', 'a (2).jpg', 'A (3).jpg', 'a', 'a.', '.a', 'a.PNG', 'é.png', 'e\u0301.png',
      '../a.png', '..\\a.png', '.._a.png', '目\0录.png', '', 'photo.v1.png']
    const formats: ImageOutputFormat[] = ['jpg', 'webp', 'png', 'jpeg']
    for (let n = 0; n < 100; n++) {
      const files = Array.from({ length: draw(60) + 1 }, (_, i) => ({
        name: names[draw(names.length)], format: formats[draw(formats.length)],
        compressedBlob: i % 3 ? new Blob([String(i)]) : undefined
      }))
      const compressed = createImageArchiveNames(files)
      const converted = createConvertedImageNames(files)
      for (const output of [compressed, converted]) {
        expect(new Set(output.map(name => name.normalize('NFC').toLowerCase())).size, output.join(' | ')).toBe(files.length)
        expect(output.every(name => !/[\/\\\x00-\x1f]/.test(name))).toBe(true)
      }
      expect(converted.every((name, i) => name.endsWith('.' + files[i].format))).toBe(true)
      expect(createImageArchiveEntries(files).map(item => item.name)).toEqual(compressed.filter((_, i) => i % 3))
      expect(createConvertedImageNames(files.slice(0, 8))).toEqual(converted.slice(0, 8))
    }
  })

  it('四种进制任意往返都保留有符号整数和超长有效位，尾随非法字符始终拒绝', () => {
    const draw = randomBelow(20261019)
    const bases: [IntegerRadix, number][] = [['bin', 2], ['oct', 8], ['dec', 10], ['hex', 16]]
    for (let i = 0; i <= 256; i++) {
      const magnitude = (1n << BigInt(i)) - 1n + BigInt(i ? draw(65536) : 0)
      const value = i % 2 ? -magnitude : magnitude
      for (const [radix, base] of bases) {
        const source = (value < 0n ? '-' : '+') + '00' + magnitude.toString(base).toUpperCase()
        const result = convertIntegerRadix(source, radix)
        for (const [target, to] of bases) expect(result[target]).toBe(value.toString(to))
        expect(() => convertIntegerRadix(source + '!', radix)).toThrow()
      }
    }
  })

  it('JSON 转义对任意 UTF-16 单元可逆，Unicode 解码只消费一层且遵守反斜杠奇偶性', () => {
    const draw = randomBelow(20261018)
    for (let i = 0; i < 512; i++) {
      const value = String.fromCharCode(...Array.from({ length: draw(40) }, () => draw(65536))) + '\n"\\u0041\0'
      expect(decodeJsonStringContent(encodeJsonStringContent(value))).toBe(value)
      const cp = draw(0x110000)
      const slashes = i % 9
      const escaped = 'u{' + cp.toString(16) + '}'
      const input = '\\'.repeat(slashes) + escaped
      const valid = cp < 0xd800 || cp > 0xdfff
      expect(decodeUnicodeEscapes(input)).toBe(slashes % 2 && valid
        ? '\\'.repeat(slashes - 1) + String.fromCodePoint(cp) : input)
    }
  })

  it('嵌套、重复键、转义与数值词法在格式化和压缩中保真，禁止静默截断不完整输入', () => {
    const draw = randomBelow(20261020)
    for (let i = 0; i < 240; i++) {
      const number = '-' + (10n ** BigInt(16 + draw(60)) + BigInt(i)) + '.00e+' + draw(500)
      const text = JSON.stringify(' {}[,] " ' + number + '\n\\u0030')
      let raw = '{"k":' + text + ',"k":' + number + ',"v":[-0,null,true,false]}'
      for (let j = 0; j < i % 17; j++) raw = j % 2 ? '[' + raw + ']' : '{"value":' + raw + '}'
      const indent = i % 2 ? '\t' : draw(11)
      const pretty = formatJsonLosslessly(raw, indent)
      expect(formatJsonLosslessly(pretty, indent)).toBe(pretty)
      expect(minifyJsonLosslessly(pretty)).toBe(raw)
      expect(getJsonNumberLiterals(pretty)).toEqual([number, '-0'])
      expect(() => minifyJsonLosslessly(raw.slice(0, -1))).toThrow()
    }
  })

  it('JSON 表格保留嵌套文本和缺列，超出精度的非零末位数值必须由用户显式转为文本', () => {
    for (let digits = 16; digits <= 80; digits++) {
      const id = '1' + '0'.repeat(digits - 2) + '3'
      expect(() => prepareJsonSpreadsheet('[{"a":{"id":' + id + '}}]')).toThrow(/安全转换/)
      const data = [{ id, a: [id, null, true] }, { id: '0', b: false }]
      expect(prepareJsonSpreadsheet(JSON.stringify(data))).toEqual([
        ['id', 'a', 'b'], [id, JSON.stringify(data[0].a), null], ['0', null, false]
      ])
    }
  })

  it('SQL 格式化和压缩不能改写合法字符串内的注释符号、换行、引号和空格', () => {
    const atoms = ['空  格', '--', '/* */', 'a,b', 'it\'\'s', '一\n二', '(x)', '😀']
    for (const a of atoms) for (const b of atoms) {
      const literal = "'" + a + b + "'"
      const sql = 'SELECT  ' + literal + ' AS col;'
      for (const fn of [formatSqlText, compressSqlText]) expect(fn(sql)).toContain(literal)
    }
  })

  it('公历完整四百年周期中，满月数、周岁、生日和闰日约定一致', () => {
    const birth = new Date(1600, 1, 29)
    for (let year = 2000; year < 2400; year++) for (const day of [27, 28, 29, 30]) {
      const now = new Date(year, 1, day, 23)
      const actual = calculateAgeCalendar(birth, now)
      const birthday = new Date(year, 1, 29)
      expect(actual.age).toBe(year - 1600 - Number(now < birthday))
      expect(actual.age).toBe(Math.floor(actual.totalMonths / 12))
      expect(actual.nextBirthdayDays === 0).toBe(day === 29)
      expect(actual.nextBirthdayDays).toBeGreaterThanOrEqual(0)
      expect(actual.nextBirthdayDays).toBeLessThanOrEqual(365)
      expect(getConstellation(now.getMonth() + 1, now.getDate())).toBeTruthy()
    }
  })

  it('跨北京时间零点逐日检查周末与假期倒数，已结束假期不得回流', () => {
    let last = getHolidayCountdown(new Date('2025-12-31T15:59:59Z'))
    for (let i = 0; i < 730; i++) {
      const midnight = Date.UTC(2026, 0, 1 + i) - 8 * 3600000
      const today = getHolidayCountdown(new Date(midnight))
      expect(today).toEqual(getHolidayCountdown(new Date(midnight + 86399999)))
      expect(today.today).toBe(new Date(midnight + 28800000).toISOString().slice(0, 10))
      if (last.weekendDays > 0) expect(today.weekendDays).toBe(last.weekendDays - 1)
      expect(today.holidays).toEqual(last.holidays.filter(h => h.end >= today.today)
        .map(h => ({ ...h, days: Math.max(0, h.days - 1) })))
      last = today
    }
  })
})
