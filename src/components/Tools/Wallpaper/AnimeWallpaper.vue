/**
* @file AnimeWallpaper.vue
* @description 随机动漫壁纸组件，提供高清动漫壁纸获取和下载功能
* @copyright Tomda (https://www.tomda.top)
* @copyright UIED技术团队 (https://fsuied.com)
* @author UIED技术团队
* @createDate 2024-01-22
*
* 功能特性：
* 1. 支持一键获取随机动漫壁纸
* 2. 支持一键下载高清壁纸
* 3. 支持实时预览和刷新
* 4. 支持加载动画和交互反馈
* 5. 本地下载，保护用户隐私
*
* 主要组件：
* - 壁纸展示区域
* - 操作按钮区域
* - 功能说明区域
* - 常见问题解答
*/

<template>
  <div class="min-h-screen">
    <div class="mx-auto">
      <!-- 主要内容区域 -->
      <div class="bg-white rounded-xl p-8 mb-4 shadow-sm">
        <div class="text-center mb-8 relative">
          <h2 class="text-4xl font-bold mb-3 relative inline-flex flex-col items-center">
            <div class="relative px-12">
              <span class="text-gray-800 hover:text-gray-600 transition-colors duration-300 cursor-pointer"
                @click="getNewWallpaper">随机动漫壁纸</span>
            </div>
          </h2>
          <p class="text-gray-500 text-sm mt-6">每次刷新都能获取一张新的高清动漫壁纸</p>
        </div>

        <!-- 壁纸展示区域 -->
        <div class="bg-gray-50 rounded-lg p-6 mb-6" style="min-height: 400px;">
          <div class="wallpaper-display" v-if="wallpaperUrl">
            <img :src="wallpaperUrl" alt="随机动漫壁纸" @error="handleImageError"
              class="w-full h-auto rounded-lg shadow-md transition-all duration-300 hover:shadow-xl hover:scale-[1.02]" />
          </div>
          <div v-else-if="loading" class="loading flex justify-center items-center h-full">
            <el-skeleton :rows="10" animated />
          </div>
          <p v-else class="py-12 text-center text-sm text-gray-600" role="status">{{ previewError }}</p>
        </div>

        <!-- 操作按钮区域 -->
        <div class="flex flex-wrap justify-center gap-4">
          <button type="button" @click="getNewWallpaper" :disabled="loading" :aria-busy="loading"
            class="inline-flex items-center justify-center px-6 py-3 bg-brand hover:bg-brand-hover text-white rounded-lg text-base disabled:opacity-60">
            <Refresh aria-hidden="true" class="w-6 h-6 mr-2" :class="{ 'motion-safe:animate-spin': loading }" />
            换一张
          </button>
          <button type="button" @click="downloadWallpaper" :disabled="!wallpaperUrl || downloading" :aria-busy="downloading"
            class="inline-flex items-center justify-center px-6 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-base disabled:opacity-60">
            <Download aria-hidden="true" class="w-6 h-6 mr-2" />
            下载壁纸
          </button>
        </div>

        <!-- 功能说明区域 -->
        <div class="mt-12 space-y-6">
          <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div class="border border-gray-100 rounded-lg p-6">
              <div class="flex items-center space-x-3 mb-4">
                <div class="w-10 h-10 rounded-lg bg-red-50 flex items-center justify-center">
                  <svg class="w-6 h-6 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"
                      d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                </div>
                <h4 class="text-base font-medium text-gray-900">高清壁纸</h4>
              </div>
              <p class="text-sm text-gray-600 leading-relaxed">
                精选高清动漫壁纸，画质清晰，适合各种设备使用
              </p>
            </div>

            <div class="border border-gray-100 rounded-lg p-6">
              <div class="flex items-center space-x-3 mb-4">
                <div class="w-10 h-10 rounded-lg bg-green-50 flex items-center justify-center">
                  <svg class="w-6 h-6 text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"
                      d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                  </svg>
                </div>
                <h4 class="text-base font-medium text-gray-900">一键下载</h4>
              </div>
              <p class="text-sm text-gray-600 leading-relaxed">
                支持一键下载功能，方便保存喜欢的壁纸
              </p>
            </div>

            <div class="border border-gray-100 rounded-lg p-6">
              <div class="flex items-center space-x-3 mb-4">
                <div class="w-10 h-10 rounded-lg bg-purple-50 flex items-center justify-center">
                  <svg class="w-6 h-6 text-purple-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"
                      d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                  </svg>
                </div>
                <h4 class="text-base font-medium text-gray-900">实时更新</h4>
              </div>
              <p class="text-sm text-gray-600 leading-relaxed">
                支持实时更新，每次刷新都能获取新的壁纸
              </p>
            </div>
          </div>
        </div>

        <!-- 常见问题解答 -->
        <div class="mt-12">
          <h3 class="text-xl font-semibold text-gray-900 mb-6">常见问题</h3>
          <div class="space-y-6">
            <div class="pb-6 border-b border-gray-200 last:border-0">
              <h4 class="text-base font-medium text-gray-900 mb-3">壁纸来源是什么？</h4>
              <p class="text-sm text-gray-600 leading-relaxed">
                所有壁纸均来自精选的动漫壁纸资源，经过筛选和优化。
              </p>
            </div>
            <div class="pb-6 border-b border-gray-200 last:border-0">
              <h4 class="text-base font-medium text-gray-900 mb-3">更新频率如何？</h4>
              <p class="text-sm text-gray-600 leading-relaxed">
                支持实时更新，您可以随时点击"换一张"按钮获取新的壁纸。
              </p>
            </div>
            <div class="pb-6 border-b border-gray-200 last:border-0">
              <h4 class="text-base font-medium text-gray-900 mb-3">图片质量如何？</h4>
              <p class="text-sm text-gray-600 leading-relaxed">
                所有壁纸都经过高清处理，确保清晰度和观感。
              </p>
            </div>
            <div class="pb-6 last:pb-0">
              <h4 class="text-base font-medium text-gray-900 mb-3">温馨提示</h4>
              <p class="text-sm text-gray-600 leading-relaxed">
                本工具所有内容均来源于互联网，仅供个人欣赏使用。如有侵权请联系我们删除。
              </p>
            </div>
          </div>
        </div>
      </div>

      <!-- 工具推荐区域 -->
      <ToolsRecommend :currentPath="route.path" />

      <!-- 提示信息 -->
      <div v-if="showToast"
        class="fixed top-4 right-4 px-4 py-2 rounded-lg text-sm text-white shadow-lg transition-all duration-300"
        :class="toastType === 'success' ? 'bg-green-500' : 'bg-red-500'">
        {{ toastMessage }}
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { Refresh, Download } from '@element-plus/icons-vue'
import { fetchWallpaper } from '@/services/wallpaper'
import { useRoute } from 'vue-router'
import ToolsRecommend from '@/components/Common/ToolsRecommend.vue'
import { validateEncodedImageBlob } from '@/utils/imageFormatConversion'

// 状态变量
const wallpaperUrl = ref('')
const loading = ref(false)
const downloading = ref(false)
const previewError = ref('')
const wallpaperExtensions: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp'
}
const route = useRoute()
const showToast = ref(false)
const toastMessage = ref('')
const toastType = ref('success')
let previewRequest: AbortController | undefined
let downloadRequest: AbortController | undefined
let disposed = false
let toastTimer: number | undefined

/** 页面离开后终止查询和下载，避免旧页面迟到的响应触发保存。 */
onBeforeUnmount(() => {
  disposed = true
  previewRequest?.abort()
  downloadRequest?.abort()
  window.clearTimeout(toastTimer)
})

/** 展示本次操作状态，新消息替换旧消息的关闭计时。 */
const showMessage = (message: string, type: 'success' | 'error') => {
  toastMessage.value = message
  toastType.value = type
  showToast.value = true
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    showToast.value = false
  }, 2000)
}

/** 请求新壁纸并校验响应，失败时保留仍可下载的上一张图片。 */
const getNewWallpaper = async () => {
  if (loading.value) return
  const controller = new AbortController()
  previewRequest = controller
  const timer = window.setTimeout(() => controller.abort(), 8000)
  try {
    loading.value = true
    previewError.value = ''
    wallpaperUrl.value = await fetchWallpaper(controller.signal)
  } catch (error) {
    if (disposed) return
    previewError.value = controller.signal.aborted ? '获取壁纸超时，请点击换一张' : '获取壁纸失败，请点击换一张'
    if (wallpaperUrl.value) showMessage(previewError.value, 'error')
    console.error('获取壁纸错误:', error)
  } finally {
    window.clearTimeout(timer)
    previewRequest = undefined
    loading.value = false
  }
}

/** 素材加载失败时提供重试指引，避免保留无法下载的地址。 */
const handleImageError = () => {
  wallpaperUrl.value = ''
  previewError.value = '这张壁纸暂时无法加载，请点击换一张'
}

/** 下载 HTTPS 图片，并按实际编码设置文件扩展名。 */
const downloadWallpaper = async () => {
  if (!wallpaperUrl.value || downloading.value) return
  const controller = new AbortController()
  downloadRequest = controller
  const timer = window.setTimeout(() => controller.abort(), 20_000)
  downloading.value = true
  try {
    const response = await fetch(wallpaperUrl.value, { signal: controller.signal })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const blob = await response.blob()
    const extension = wallpaperExtensions[blob.type]
    if (!extension) throw new Error('壁纸未返回可下载的图片')
    await validateEncodedImageBlob(blob, extension)
    if (controller.signal.aborted) return
    const url = window.URL.createObjectURL(blob)

    const a = document.createElement('a')
    a.href = url
    a.download = '动漫壁纸_' + Date.now() + '.' + extension
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    window.URL.revokeObjectURL(url)

    showMessage('下载成功', 'success')
  } catch (error) {
    if (disposed) return
    showMessage('下载失败，请稍后重试', 'error')
    console.error('下载错误:', error)
  } finally {
    window.clearTimeout(timer)
    downloadRequest = undefined
    downloading.value = false
  }
}

onMounted(getNewWallpaper)
</script>
