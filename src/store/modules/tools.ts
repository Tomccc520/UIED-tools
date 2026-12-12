import { defineStore } from 'pinia'
import { getToolsCate } from '../../components/Tools/tools'
import { getWebInfo } from '../../api/webinfo'
import { getSitePublicConfig, type SiteHotToolItem } from '@/services/siteConfig'
import type { Tool, ToolCategory } from '@/types/tools'
import { buildHotTools, createToolLookup, flattenToolsFromCategories, getNewToolsFromCategories, getUtilityToolsFromCategories } from '@/services/toolCatalog'
import { filterToolCategoriesForRelease } from '@/config/standaloneTools'

interface ToolInfoQuery {
  id?: number
  title?: string
  route?: string
  cateId?: number
}

interface State {
  list: Tool[]
  toolInfo: Tool | null
  cates: ToolCategory[]
  recommends: Tool[]
  ipData: any
  webInfo: any
}

/**
 * 函数说明：热门工具兜底数据，与后台默认配置保持一致，避免接口异常时出现“链接被替换”感知。
 */
const getFallbackHotTools = (): SiteHotToolItem[] => {
  return [
    { title: 'Adobe 正版全家桶可用AI', desc: 'Adobe 正版全家桶可用AI', link: 'https://universalbus.cn/?s=lPLG02aydo' },
    { title: 'Gemini3 可用 nanobanana', desc: 'Gemini3 可用 nanobanana', link: 'https://universalbus.cn/?s=lPLG02aydo' },
    { title: 'AI学习网站', desc: '每天逛一逛', link: 'https://www.uied.cn/category/aigc/ai' },
    { title: '免费AI生成PPT', desc: 'AI智能生成PPT', link: 'https://www.aippt.cn/?utm_type=Navweb&utm_source=bbdh&utm_page=aippt&utm_plan=ppt&utm_unit=AIPPT&utm_keyword=40471047' },
    { title: 'AIGC学习网站', desc: 'UIED技术团队官网', link: 'https://uied.cn/' },
    { title: 'AIGC工具', desc: 'AI智能工具集合', link: 'https://universalbus.cn/?s=lPLG02aydo' },
    { title: 'Midjourney绘画', desc: 'AI绘画生成工具', link: 'https://nf.video/czybtp/?gid=26' },
    { title: 'GPT-5.2', desc: '最新版GPT-5.2智能对话工具', link: 'https://nf.video/oemcwv/?gid=18' },
    { title: 'ChatExcel表格', desc: 'AI Excel 数据分析辅助工具', link: 'https://www.chatexcel.com/#/home?partner_uuid=4227AB911C6531FF898C5E7BB54757E6' }
  ]
}

/**
 * 函数说明：判断链接是否为外链，支持 http/https 协议
 */
const isExternalLink = (url: string): boolean => /^https?:\/\//i.test(url)

// 以各 Pinia 实例的当前分类数组为弱键，缓存命中时不重复克隆或触发整页刷新。
const catalogSources = new WeakMap<ToolCategory[], ToolCategory[]>()

/**
 * 函数说明：深拷贝工具分类数据，避免组件层对 store 原始数据产生引用污染
 */
const cloneToolCategories = (categories: ToolCategory[]): ToolCategory[] => {
  return categories.map((category) => ({
    ...category,
    list: category.list.map((subCategory) => ({
      ...subCategory,
      list: subCategory.list.map((tool) => ({ ...tool }))
    }))
  }))
}

export const useToolsStore = defineStore('tools', {
  state: (): State => ({
    list: [],
    toolInfo: null,
    cates: [],
    recommends: [],
    ipData: null,
    webInfo: null
  }),
  getters: {
    /** 目录或其入口变化时自动重建索引，路由切换只查当前工具。 */
    lookupTool: state => createToolLookup(state.cates),
    /** 同一版目录只计算一次新品列表。 */
    newTools: state => getNewToolsFromCategories(state.cates),
    /** 同一版目录只计算一次常驻推荐。 */
    utilityTools: state => getUtilityToolsFromCategories(state.cates)
  },
  actions: {
    async getRecommends(forceRefresh = false) {
      // 仅在首屏没有数据时回填默认值，后台发布后的刷新过程不闪回旧广告
      if (!this.recommends.length) {
        this.recommends = buildHotTools(getFallbackHotTools(), [], 1000, isExternalLink)
      }

      try {
        // 首次加载复用站点配置缓存，后台发布通知触发刷新时才绕过缓存。
        const siteConfig = await getSitePublicConfig({ forceRefresh })
        if (siteConfig.hotTools.length > 0) {
          this.recommends = buildHotTools(siteConfig.hotTools, siteConfig.toolCategories, 1000, isExternalLink)
        }
      } catch (error) {
        console.error('获取热门工具配置失败，使用默认配置:', error)
      }
    },
    async getWebInfo(params: any) {
      try {
        const res: any = await getWebInfo(params)
        if (res.code == 200) {
          this.webInfo = res.data
        } else {
          // 处理错误，或者清空 webInfo
          console.error('Web info fetch failed:', res.message)
          this.webInfo = {} // 或者 null
        }
      } catch (error) {
        console.error('Web info fetch error:', error)
        this.webInfo = {}
      }
    },
    async getToolInfo(params: ToolInfoQuery) {
      try {
        if (!this.cates.length) {
          await this.getToolCate()
        }
        const routeValue = params.route?.trim()
        const toolId = params.id
        const titleValue = params.title?.trim()

        const matchedTool = routeValue
          ? this.lookupTool(routeValue)
          : flattenToolsFromCategories(this.cates).find(tool => {
            if (typeof toolId === 'number') {
              return tool.id === toolId
            }
            if (titleValue) {
              return tool.title === titleValue
            }
            return false
          })

        this.toolInfo = matchedTool || null
        return this.toolInfo
      } catch (error) {
        console.error('获取工具详情失败:', error)
        this.toolInfo = null
        return null
      }
    },
    /** 初次读取先展示本地目录；配置过期或主动刷新时再替换，保留读取期间已有的目录。 */
    async getToolCate(forceRefresh = false) {
      if (!this.cates.length) this.cates = cloneToolCategories(getToolsCate())
      try {
        const { toolCategories } = await getSitePublicConfig({ forceRefresh })
        if (catalogSources.get(this.cates) === toolCategories && !forceRefresh) return
        if (toolCategories.length) {
          this.cates = cloneToolCategories(filterToolCategoriesForRelease(toolCategories))
        } else if (catalogSources.has(this.cates) || forceRefresh) {
          this.cates = cloneToolCategories(getToolsCate())
        }
        catalogSources.set(this.cates, toolCategories)
      } catch (error) {
        console.error('获取工具分类失败:', error)
        this.cates = cloneToolCategories(getToolsCate())
      }
    },
    /** 兼容旧入口，返回独立的工具列表。 */
    toolsList(): Tool[] {
      return this.getAllTools()
    },
    /** 为 AI 搜索保留小类标题作为分类的历史语义。 */
    getAllTools(): Tool[] {
      return this.cates.flatMap(category => category.list.flatMap(group =>
        group.list.map(tool => ({ ...tool, cate: group.title }))))
    }
  }
})
