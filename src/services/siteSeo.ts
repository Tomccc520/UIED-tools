/**
 * @file siteSeo.ts
 * @description 站点 SEO 运行时消费服务，统一合并路由静态信息、后台页面配置与工具配置
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-04-05
 */

import type { RouteLocationNormalizedLoaded, RouteLocationNormalized } from 'vue-router'
import type { SitePublicConfig, SiteSeoPageItem } from '@/services/siteConfig'
import type { Tool } from '@/types/tools'
import { createToolLookup, toolEntryKey as normalizeSeoPath } from './toolCatalog'
import { getDefaultSitePublicConfig, getSitePublicConfig, normalizeToolSeoTitle } from '@/services/siteConfig'
import { getToolsCate } from '@/components/Tools/tools'
import toolSeoOverrides from '@/config/tool-seo-overrides.json'

type RouteLike = Pick<RouteLocationNormalizedLoaded | RouteLocationNormalized, 'path' | 'fullPath' | 'meta'>

interface ResolvedSeoPayload {
  title: string
  keywords: string
  description: string
  image: string
  geoSummary: string
  geoQuestions: string
  canonicalPath: string
}

interface LocalToolSeo {
  title: string
  description: string
  keywords: string
  url: string
}

let seoRequestSerial = 0
// SEO 仅读取默认配置，共用此快照，避免每次导航都复制一次更新记录。
const defaultSeoConfig = getDefaultSitePublicConfig()

/**
 * 函数说明：生成当前路由的候选匹配键，优先匹配完整路径，再回退到纯 path。
 */
const buildRouteMatchCandidates = (route: RouteLike): string[] => {
  const path = normalizeSeoPath(route.path || '')
  const full = route.fullPath === route.path ? path : normalizeSeoPath(route.fullPath || '')
  return full && path && full !== path ? [full, path] : [full || path].filter(Boolean)
}

/** 严格按完整入口、无参入口的顺序获取文案，避免同路径下另一个模式的标题覆盖当前页面。 */
const matchToolSeo = (lookup: ReturnType<typeof createToolLookup>, candidates: string[]): Tool | null => {
  for (const candidate of candidates) {
    const tool = lookup(candidate, 'exact')
    if (tool) return tool
  }
  return null
}

let localToolLookup: ReturnType<typeof createToolLookup> | undefined

/** 函数说明：从本地工具注册表读取页面专属文案，接口不可用或目录为空时仍保留当前工具身份。 */
const findLocalToolSeo = (route: RouteLike, candidates: string[]): LocalToolSeo | null => {
  const path = normalizeSeoPath(route.path || '').split('?')[0]
  const override = (toolSeoOverrides as Record<string, Omit<LocalToolSeo, 'url' | 'keywords'> & { keywords?: string }>)[path]
  if (override) return { keywords: override.title, ...override, url: path }
  localToolLookup ??= createToolLookup(getToolsCate())
  const tool = matchToolSeo(localToolLookup, candidates)
  return tool ? {
    title: tool.title,
    description: tool.desc,
    keywords: [tool.title, tool.cate, '在线工具'].filter(Boolean).join(','),
    url: tool.url
  } : null
}

/**
 * 函数说明：按当前路由匹配后台页面 SEO 配置，适用于首页、更新页、登录页等非工具页。
 */
const findPageSeoSource = (pages: SiteSeoPageItem[], candidateList: string[]): SiteSeoPageItem | null => {
  if (!candidateList.length || !pages.length) {
    return null
  }

  for (const candidate of candidateList) {
    const page = pages.find((item) => normalizeSeoPath(item.path) === candidate)
    if (page) return page
  }
  return null
}

/**
 * 函数说明：返回第一个非空字符串，统一处理 SEO 字段回退顺序。
 */
const pickFirstText = (...values: unknown[]): string => {
  for (const value of values) {
    const text = String(value || '').trim()
    if (text) {
      return text
    }
  }
  return ''
}

/** 函数说明：比较 SEO 文案时忽略大小写和标点，识别旧数据中复制到工具页的站点通用文案。 */
const normalizeSeoComparison = (value: unknown): string => String(value || '')
  .trim()
  .toLowerCase()
  .replace(/[\s\p{P}\p{S}]/gu, '')

/** 预先整理站点通用文案的比较键，供工具页排除重复内容。 */
const collectSiteTexts = (siteConfig: SitePublicConfig) => [
  siteConfig.webName,
  siteConfig.seoDefaultTitle,
  siteConfig.seoDefaultDescription,
  import.meta.env.VITE_APP_TITLE,
  import.meta.env.VITE_APP_DESC
].map(normalizeSeoComparison).filter(Boolean)
const defaultSiteTexts = collectSiteTexts(defaultSeoConfig)

/** 从候选文案中选择首个独立的工具标题或描述，默认文案比较键由标题与描述共享。 */
const pickToolSpecificText = (siteWideValues: string[], ...values: unknown[]): string => {
  for (const value of values) {
    const text = pickFirstText(value)
    const comparable = normalizeSeoComparison(text)
    if (!comparable || siteWideValues.includes(comparable)) continue
    if (/^(?:uied(?:tools)?|tools)?(?:免费)?(?:在线)?工具(?:大全|集合|集|箱)?(?:tools)?$/.test(comparable)) continue
    return text
  }
  return ''
}

/** 函数说明：移除统计查询参数；仅目录明确声明且与当前入口匹配的业务查询才进入规范链接。 */
const resolveCanonicalPath = (route: RouteLike, candidates: string[], declaredPaths: unknown[]): string => {
  for (const declaredPath of declaredPaths) {
    const normalized = normalizeSeoPath(String(declaredPath || ''))
    if (normalized.includes('?') && candidates.includes(normalized)) return normalized
  }
  return normalizeSeoPath(route.path || '/').split('?')[0] || '/'
}

/**
 * 函数说明：构建最终文档标题，避免站点名重复拼接。
 */
const buildDocumentTitle = (rawTitle: string, webName: string): string => {
  const title = normalizeToolSeoTitle(rawTitle)
  const brand = String(webName || '').trim()
  if (!title) {
    return brand || 'UIED Tools'
  }
  if (!brand) {
    return title
  }
  if (title.includes(brand)) {
    return title
  }
  return `${title} - ${brand}`
}

/**
 * 函数说明：合并后台配置、工具配置与路由静态 meta，生成最终 SEO 结果。
 */
const resolveRouteSeoPayload = (route: RouteLike, siteConfig: SitePublicConfig): ResolvedSeoPayload => {
  const routeMeta = route.meta || {}
  const candidates = buildRouteMatchCandidates(route)
  const toolSource = siteConfig.toolCategories.length ? matchToolSeo(createToolLookup(siteConfig.toolCategories), candidates) : null
  const defaultPage = findPageSeoSource(defaultSeoConfig.seoPages, candidates)
  const pageSource = siteConfig.seoPages === defaultSeoConfig.seoPages ? defaultPage : findPageSeoSource(siteConfig.seoPages, candidates)
  const localSource = findLocalToolSeo(route, candidates)
  const isToolPage = String(route.path || '').startsWith('/tools/')
  const siteTexts = siteConfig === defaultSeoConfig || !isToolPage ? defaultSiteTexts : collectSiteTexts(siteConfig)
  const webName = siteConfig.webName || import.meta.env.VITE_APP_TITLE || 'UIED Tools'
  const fallbackTitle = isToolPage ? pickToolSpecificText(
    siteTexts,
    pageSource?.title,
    toolSource?.seoTitle,
    routeMeta.title,
    localSource?.title,
    defaultPage?.title,
    toolSource?.title
  ) || webName : pickFirstText(
    pageSource?.title,
    toolSource?.seoTitle,
    routeMeta.title,
    toolSource?.title,
    defaultPage?.title,
    siteConfig.seoDefaultTitle,
    webName
  )
  const fallbackKeywords = pickFirstText(
    toolSource?.seoKeywords,
    pageSource?.keywords,
    routeMeta.keywords,
    localSource?.keywords,
    defaultPage?.keywords,
    siteConfig.seoDefaultKeywords
  )
  const fallbackDescription = isToolPage ? pickToolSpecificText(
    siteTexts,
    toolSource?.seoDescription,
    pageSource?.description,
    routeMeta.description,
    localSource?.description,
    defaultPage?.description,
    toolSource?.desc
  ) : pickFirstText(
    toolSource?.seoDescription,
    pageSource?.description,
    routeMeta.description,
    toolSource?.desc,
    defaultPage?.description,
    siteConfig.seoDefaultDescription,
    import.meta.env.VITE_APP_DESC,
    'UIED免费在线工具大全'
  )
  const fallbackImage = pickFirstText(
    toolSource?.seoImage,
    pageSource?.image,
    routeMeta.image,
    defaultPage?.image,
    siteConfig.seoDefaultImage,
    '/favicon.ico'
  )
  const geoSummary = pickFirstText(toolSource?.geoSummary, fallbackDescription)
  const geoQuestions = pickFirstText(toolSource?.geoQuestions)

  return {
    title: buildDocumentTitle(fallbackTitle, webName),
    keywords: fallbackKeywords,
    description: fallbackDescription,
    image: fallbackImage,
    geoSummary,
    geoQuestions,
    canonicalPath: resolveCanonicalPath(route, candidates, [pageSource?.path, toolSource?.url, localSource?.url])
  }
}

/**
 * 函数说明：设置或创建单个 meta 标签，保证 SEO 字段更新有唯一出口。
 */
const upsertMetaTag = (selector: string, attrName: string, attrValue: string): void => {
  let metaElement = document.querySelector(selector)
  if (!metaElement) {
    metaElement = document.createElement('meta')
    if (attrName === 'name') {
      metaElement.setAttribute('name', selector.match(/meta\[name="([^"]+)"\]/)?.[1] || '')
    }
    if (attrName === 'property') {
      metaElement.setAttribute('property', selector.match(/meta\[property="([^"]+)"\]/)?.[1] || '')
    }
    document.head.appendChild(metaElement)
  }
  metaElement.setAttribute('content', attrValue)
}

/** 函数说明：生成当前路由的元数据与结构化数据，供构建和浏览器共用。 */
export const getRouteSeoDocument = (route: RouteLike, origin: string, siteConfig = defaultSeoConfig) => {
  const seo = resolveRouteSeoPayload(route, siteConfig)
  const siteUrl = origin.replace(/\/+$/, '')
  const canonical = new URL(seo.canonicalPath, siteUrl + '/').href
  const image = /^https?:\/\//i.test(seo.image) ? seo.image : siteUrl + '/' + seo.image.replace(/^\/+/, '')
  const siteName = siteConfig.webName || import.meta.env.VITE_APP_TITLE || 'UIED Tools'
  const schema = {
    '@context': 'https://schema.org',
    '@type': normalizeSeoPath(route.path || '') === '/about' ? 'AboutPage' : 'WebPage',
    name: seo.title,
    description: seo.description,
    url: canonical,
    inLanguage: 'zh-CN',
    primaryImageOfPage: { '@type': 'ImageObject', url: image },
    isPartOf: { '@type': 'WebSite', name: siteName, url: siteUrl + '/' },
    ...(seo.geoSummary ? { abstract: seo.geoSummary } : {}),
    ...(seo.geoQuestions
      ? {
          mainEntity: {
            '@type': 'Question',
            name: seo.geoQuestions.split(/[；;\n]/).map((item) => item.trim()).filter(Boolean)[0] || seo.title,
            acceptedAnswer: { '@type': 'Answer', text: seo.geoSummary || seo.description }
          }
        }
      : {})
  }
  return {
    title: seo.title,
    canonical,
    schema,
    meta: {
      name: {
        keywords: seo.keywords,
        description: seo.description,
        robots: String(route.meta?.robots || '').trim() || 'index,follow,max-image-preview:large',
        'twitter:card': 'summary_large_image',
        'twitter:title': seo.title,
        'twitter:description': seo.description,
        'twitter:image': image
      },
      property: {
        'og:title': seo.title,
        'og:site_name': siteName,
        'og:description': seo.description,
        'og:type': 'website',
        'og:locale': 'zh_CN',
        'og:url': canonical,
        'og:image': image
      }
    }
  }
}

/** 函数说明：把当前路由的 SEO 数据写入浏览器文档。 */
const applyResolvedSeoToDocument = (route: RouteLike, siteConfig: SitePublicConfig): void => {
  const origin = import.meta.env.VITE_APP_URL || window.location.origin
  const { title, canonical, schema, meta } = getRouteSeoDocument(route, origin, siteConfig)
  document.title = title
  for (const [key, value] of Object.entries(meta.name)) {
    upsertMetaTag('meta[name="' + key + '"]', 'name', value)
  }
  for (const [key, value] of Object.entries(meta.property)) {
    upsertMetaTag('meta[property="' + key + '"]', 'property', value)
  }

  let canonicalElement = document.querySelector('link[rel="canonical"]')
  if (!canonicalElement) {
    canonicalElement = document.createElement('link')
    canonicalElement.setAttribute('rel', 'canonical')
    document.head.appendChild(canonicalElement)
  }
  canonicalElement.setAttribute('href', canonical)

  let schemaElement = document.querySelector<HTMLScriptElement>('script#site-route-seo-schema')
  if (!schemaElement) {
    schemaElement = document.createElement('script')
    schemaElement.id = 'site-route-seo-schema'
    schemaElement.type = 'application/ld+json'
    document.head.appendChild(schemaElement)
  }
  schemaElement.textContent = JSON.stringify(schema)
}

/**
 * 函数说明：使用默认站点配置立即写入 SEO，作为后台配置异步回填前的同步兜底。
 */
export const applyRouteSeoFallback = (route: RouteLike): void => {
  seoRequestSerial += 1
  if (typeof document === 'undefined') {
    return
  }
  applyResolvedSeoToDocument(route, defaultSeoConfig)
}

/**
 * 函数说明：读取后台站点配置并写入当前路由 SEO，作为最终生效入口。
 */
export const applyRouteSeo = async (route: RouteLike): Promise<void> => {
  if (typeof document === 'undefined') {
    return
  }
  const requestSerial = ++seoRequestSerial
  applyResolvedSeoToDocument(route, defaultSeoConfig)
  let siteConfig: SitePublicConfig
  try {
    siteConfig = await getSitePublicConfig()
  } catch {
    // 配置不可用时保留已写入的工具专属兜底，避免拒绝的 Promise 清空元数据。
    return
  }
  if (requestSerial !== seoRequestSerial) {
    return
  }
  applyResolvedSeoToDocument(route, siteConfig)
}
