/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
import figlet from 'figlet'

// 只打包界面提供的 21 款字体。每款由 Vite 在首次选择时加载，不请求公共 CDN。
const loaders = {
  'Alpha': () => import('figlet/importable-fonts/Alpha.js'),
  'Avatar': () => import('figlet/importable-fonts/Avatar.js'),
  'Banner': () => import('figlet/importable-fonts/Banner.js'),
  'Banner3-D': () => import('figlet/importable-fonts/Banner3-D.js'),
  'Basic': () => import('figlet/importable-fonts/Basic.js'),
  'Bear': () => import('figlet/importable-fonts/Bear.js'),
  'Big Money-ne': () => import('figlet/importable-fonts/Big Money-ne.js'),
  'Big': () => import('figlet/importable-fonts/Big.js'),
  'Block': () => import('figlet/importable-fonts/Block.js'),
  'Epic': () => import('figlet/importable-fonts/Epic.js'),
  'Ghost': () => import('figlet/importable-fonts/Ghost.js'),
  'Knob': () => import('figlet/importable-fonts/Knob.js'),
  'Linux': () => import('figlet/importable-fonts/Linux.js'),
  'Mini': () => import('figlet/importable-fonts/Mini.js'),
  'Mirror': () => import('figlet/importable-fonts/Mirror.js'),
  'Peaks': () => import('figlet/importable-fonts/Peaks.js'),
  'Slant': () => import('figlet/importable-fonts/Slant.js'),
  'Small': () => import('figlet/importable-fonts/Small.js'),
  'Stellar': () => import('figlet/importable-fonts/Stellar.js'),
  'Thin': () => import('figlet/importable-fonts/Thin.js'),
  'Wow': () => import('figlet/importable-fonts/Wow.js')
}

export type FontName = keyof typeof loaders
export const fontOptions = Object.keys(loaders) as FontName[]
const loaded = new Set<FontName>()

/** 读取所选字体并将文本转换为字符画，失败时允许再次加载，不复用失败的结果。 */
export async function renderAscii(content: string, font: FontName): Promise<string> {
  if (!loaded.has(font)) {
    const data = await loaders[font]()
    figlet.parseFont(font, data.default)
    loaded.add(font)
  }
  return figlet.textSync(content, { font, width: 120, whitespaceBreak: true })
}
