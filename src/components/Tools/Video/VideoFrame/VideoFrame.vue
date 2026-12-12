<!--
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2025-9-22
 -->

<script setup lang="ts">
/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2025-9-22
 */
import { computed, ref, onUnmounted } from 'vue'
import ToolsRecommend from '@/components/Common/ToolsRecommend.vue'
import VideoToolNotice from '@/components/Tools/Video/Shared/VideoToolNotice.vue'
import { useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'
import { createConvertedImageNames, encodeImageCanvas } from '@/utils/imageFormatConversion'
import { buildMediaArchive, downloadMediaBlob } from '@/utils/mediaArchive'
import { useToolConsume } from '@/composables/useToolConsume'

const route = useRoute()
const { ensureToolConsume } = useToolConsume()

const fileInput = ref<HTMLInputElement | null>(null)
const videoFile = ref<File | null>(null)
const videoUrl = ref<string>('')
const videoRef = ref<HTMLVideoElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const currentTime = ref(0)
const duration = ref(0)
interface Screenshot {
  url: string
  blob: Blob
  time: number
}

const screenshots = ref<Screenshot[]>([])
const MAX_FRAMES = 100
const showAutoExtract = ref(false)
const extractMode = ref<'interval' | 'count'>('count')
const extractCount = ref(10)
const extractInterval = ref(5)
const isExtracting = ref(false)
const isCapturing = ref(false)
const isPackaging = ref(false)
const extractProgress = ref(0)
const isBusy = computed(() => isExtracting.value || isCapturing.value || isPackaging.value)
const extractionStatus = ref('')
let disposed = false
let extraction: AbortController | null = null

/** 释放所有截图的对象地址，确保换源后只显示当前视频的结果。 */
function clearScreenshots() {
  for (const screenshot of screenshots.value) URL.revokeObjectURL(screenshot.url)
  screenshots.value = []
}

/** 统一选择与拖入入口，换源时立即清除旧时长和截图。 */
function setVideoFile(file?: File) {
  if (!file || isBusy.value || disposed) return
  if (!file.type.startsWith('video/')) {
    ElMessage.warning('请选择有效的视频文件')
    return
  }
  if (videoUrl.value) URL.revokeObjectURL(videoUrl.value)
  clearScreenshots()
  videoFile.value = file
  videoUrl.value = URL.createObjectURL(file)
  duration.value = 0
  currentTime.value = 0
  extractionStatus.value = ''
}

/** 读取原生选择器的文件后立即复位，允许重新选择相同文件。 */
function handleFileChange(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  target.value = ''
  setVideoFile(file)
}

/** 同步当前播放位置，抽帧时由批次进度反馈代替。 */
function handleTimeUpdate() {
  if (videoRef.value && !isExtracting.value) currentTime.value = videoRef.value.currentTime
}

/** 加载媒体时长，只允许对有限时长的视频进行批量抽帧。 */
function handleLoadedMetadata() {
  const value = videoRef.value?.duration
  duration.value = value && Number.isFinite(value) ? value : 0
}

/** 等待视频定位完成。相同位置直接读取；失败、超时、取消都会移除事件监听。 */
function seekToFrame(video: HTMLVideoElement, time: number, signal: AbortSignal) {
  if (signal.aborted) return Promise.reject(signal.reason)
  if (!video.seeking && video.readyState >= 2 && Math.abs(video.currentTime - time) < 0.001) return Promise.resolve()
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => finish(new Error('等待视频定位超时')), 8000)
    /** 结算定位，释放事件监听和计时器。 */
    function finish(error?: unknown) {
      window.clearTimeout(timer)
      video.removeEventListener('seeked', seeked)
      video.removeEventListener('error', failed)
      signal.removeEventListener('abort', abort)
      if (error) reject(error)
      else resolve()
    }
    /** 接收本次定位对应的完成信号。 */
    function seeked() { finish() }
    /** 将媒体读取错误交给当前抽帧任务。 */
    function failed() { finish(new Error('视频无法读取指定画面')) }
    /** 取消后停止等待旧视频事件。 */
    function abort() { finish(signal.reason) }
    video.addEventListener('seeked', seeked, { once: true })
    video.addEventListener('error', failed, { once: true })
    signal.addEventListener('abort', abort, { once: true })
    try {
      video.currentTime = time
    } catch (error) {
      finish(error)
    }
  })
}

/** 捕获当前已解码画面为 PNG Blob，返回是否新增了一张截图。 */
async function captureFrame(video: HTMLVideoElement, signal?: AbortSignal) {
  const canvas = canvasRef.value
  if (!canvas || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
    throw new Error('视频画面尚未准备好')
  }
  const time = video.currentTime
  if (screenshots.value.some(shot => Math.abs(shot.time - time) < 0.002)) return false
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建截图画布')
  try {
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    const blob = await encodeImageCanvas(canvas, 'png', 1)
    if (disposed || signal?.aborted || video !== videoRef.value) return false
    screenshots.value.unshift({ time, blob, url: URL.createObjectURL(blob) })
    return true
  } finally {
    canvas.width = 1
    canvas.height = 1
  }
}

/** 在计费前确认当前帧可读取，并锁定动作，避免连点发起多次授权。 */
async function captureCurrentFrame() {
  const video = videoRef.value
  if (!video || isBusy.value || disposed) return
  if (video.readyState < 2 || video.seeking) {
    ElMessage.warning('请等视频画面加载完成后再截图')
    return
  }
  if (screenshots.value.length >= MAX_FRAMES) {
    ElMessage.warning(`最多保留 ${MAX_FRAMES} 张截图，请先删除部分截图`)
    return
  }
  if (screenshots.value.some(shot => Math.abs(shot.time - video.currentTime) < 0.002)) {
    ElMessage.info('该位置的截图已在列表中')
    return
  }
  isCapturing.value = true
  const resumePlayback = !video.paused
  video.pause()
  try {
    const allowed = await ensureToolConsume({
      toolKey: 'video-frame',
      action: 'capture',
      loginWarningText: '请先登录后再使用视频抽帧',
      showConsumeSuccessToast: true
    })
    if (allowed && !disposed) await captureFrame(video)
  } catch {
    if (!disposed) ElMessage.error('截图失败，请在画面加载后重试')
  } finally {
    isCapturing.value = false
    if (!disposed && resumePlayback) void video.play().catch(() => undefined)
  }
}

/** 在授权前校验数量或时间间隔，并为当前批次生成有上限的定位列表。 */
function extractPoints() {
  const interval = Number(extractInterval.value)
  const count = extractMode.value === 'count' ? Number(extractCount.value) : Math.ceil(duration.value / interval) - 1
  if (!Number.isInteger(count) || count < 1 || (extractMode.value === 'interval' && interval <= 0)) {
    ElMessage.warning('请选择有效的抽帧数量或时间间隔')
    return
  }
  if (count > MAX_FRAMES - screenshots.value.length) {
    ElMessage.warning(`列表最多保留 ${MAX_FRAMES} 张截图，请减少提取数量或增大间隔`)
    return
  }
  const step = extractMode.value === 'count' ? duration.value / (count + 1) : interval
  return Array.from({ length: count }, (_, index) => step * (index + 1))
}

/** 按快照定位并提取；成功或失败均恢复界面，已生成的帧继续可用。 */
async function startAutoExtract() {
  const video = videoRef.value
  if (!video || isBusy.value || disposed) return
  if (duration.value <= 0) {
    ElMessage.warning('请先加载有效的视频')
    return
  }
  const points = extractPoints()
  if (!points) return
  const controller = new AbortController()
  extraction = controller
  const signal = controller.signal
  isExtracting.value = true
  extractProgress.value = 0
  extractionStatus.value = ''
  let captured = 0
  let resumePlayback = false
  try {
    const allowed = await ensureToolConsume({
      toolKey: 'video-frame',
      action: 'auto-extract',
      loginWarningText: '请先登录后再使用智能抽帧',
      showConsumeSuccessToast: true
    })
    if (!allowed || signal.aborted) return
    showAutoExtract.value = false
    resumePlayback = !video.paused
    video.pause()
    for (const [index, time] of points.entries()) {
      await seekToFrame(video, time, signal)
      if (signal.aborted) break
      if (await captureFrame(video, signal)) captured++
      extractProgress.value = Math.round((index + 1) * 100 / points.length)
    }
    if (!signal.aborted) extractionStatus.value = `已新增 ${captured} 张截图`
  } catch {
    if (!signal.aborted && !disposed) {
      extractionStatus.value = `已保留 ${captured} 张截图。视频定位或读取失败，请重试。`
    }
  } finally {
    extraction = null
    isExtracting.value = false
    if (!disposed) {
      currentTime.value = video.currentTime
      if (signal.aborted) extractionStatus.value = `已取消抽帧，保留 ${captured} 张新截图。`
      if (resumePlayback) void video.play().catch(() => undefined)
    }
  }
}

/** 主动停止当前抽帧，已经完成的截图仍可下载。 */
function cancelExtraction() { extraction?.abort() }

/** 微调播放位置，抽帧期间禁止其它定位动作。 */
function stepFrame(frames: number) {
  const video = videoRef.value
  if (video && !isBusy.value) video.currentTime = Math.max(0, Math.min(duration.value, video.currentTime + frames * 0.04))
}

/** 将时刻格式化为显示及文件名使用的分、秒和百分秒。 */
function formatTime(seconds: number) {
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  const ms = Math.floor((seconds % 1) * 100)
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}.${ms.toString().padStart(2, '0')}`
}

/** 生成与视频位置相关的 PNG 下载名称。 */
function frameFilename(time: number) {
  return `frame_${formatTime(time).replace(/[:.]/g, '_')}.png`
}

/** 登录检查后下载单帧；视频已更换或截图已删除时终止迟到的下载。 */
async function downloadImage(item: Screenshot) {
  if (isBusy.value || disposed) return
  const canDownload = await ensureToolConsume({
    toolKey: 'video-frame',
    action: 'download',
    mode: 'check-login',
    loginWarningText: '请先登录后再下载截图'
  })
  if (canDownload && !disposed && screenshots.value.includes(item)) downloadMediaBlob(item.blob, frameFilename(item.time))
}

/** 快照截图并使用唯一 ZIP 文件名，避免接近的时间戳互相覆盖。 */
async function downloadAll() {
  if (!screenshots.value.length || isBusy.value || disposed) return
  isPackaging.value = true
  try {
    const canDownload = await ensureToolConsume({
      toolKey: 'video-frame',
      action: 'download-all',
      mode: 'check-login',
      loginWarningText: '请先登录后再打包下载截图'
    })
    if (!canDownload || disposed) return
    const entries = [...screenshots.value]
    const names = createConvertedImageNames(entries.map(shot => ({ name: frameFilename(shot.time), format: 'png' })))
    const content = await buildMediaArchive(entries.map((shot, index) => ({ name: names[index], blob: shot.blob })), 'video_frames')
    if (!disposed) downloadMediaBlob(content, 'video_frames.zip')
  } catch {
    if (!disposed) ElMessage.error('打包下载失败，请重试')
  } finally {
    isPackaging.value = false
  }
}

/** 移除指定截图并回收对应的图片资源。 */
function removeScreenshot(index: number) {
  if (isBusy.value) return
  const [shot] = screenshots.value.splice(index, 1)
  if (shot) URL.revokeObjectURL(shot.url)
}

onUnmounted(() => {
  disposed = true
  extraction?.abort()
  clearScreenshots()
  if (videoUrl.value) URL.revokeObjectURL(videoUrl.value)
})

/** 接收拖放的视频，沿用原生选择器的校验规则。 */
function dropHandler(event: DragEvent) {
  event.preventDefault()
  setVideoFile(event.dataTransfer?.files[0])
}

/** 阻止浏览器将拖入的视频作为新页面打开。 */
function dragOverHandler(event: DragEvent) { event.preventDefault() }
</script>

<template>
  <div class="video-mobile-page min-h-screen">
    <div class="mx-auto">
      <div class="video-mobile-workspace bg-white rounded-xl p-8 mb-4 shadow-sm">
        <div class="text-center mb-10 relative">
          <div class="absolute inset-0 flex items-center justify-center opacity-10 pointer-events-none">
            <div class="w-64 h-64 bg-indigo-400 rounded-full blur-3xl"></div>
            <div class="w-64 h-64 bg-purple-400 rounded-full blur-3xl -ml-20"></div>
          </div>
          <h1
            class="video-mobile-title text-4xl font-bold mb-4 relative inline-block bg-clip-text text-transparent bg-gradient-to-r from-indigo-600 to-pink-600">
            免费视频抽帧工具
          </h1>
          <p class="text-gray-500 text-lg max-w-2xl mx-auto relative z-10">
            在线提取视频画面，支持精确截图和一键批量下载，本地处理保护隐私
          </p>
        </div>
        <VideoToolNotice class="mb-8" />

        <!-- Initial Upload Area -->
        <div v-if="!videoUrl" @drop="dropHandler" @dragover="dragOverHandler"
          class="video-mobile-upload border-2 border-dashed border-gray-300 rounded-xl p-16 text-center hover:border-indigo-500 hover:bg-indigo-50 transition-all cursor-pointer mb-8 group"
          @click="fileInput?.click()" role="button" tabindex="0" aria-label="选择视频" @keydown.enter="fileInput?.click()" @keydown.space.prevent="fileInput?.click()">
          <input type="file" ref="fileInput" class="hidden" accept="video/*" @change="handleFileChange" />
          <div
            class="w-20 h-20 bg-indigo-50 text-indigo-500 rounded-2xl flex items-center justify-center mx-auto mb-6 group-hover:scale-110 transition-transform duration-300">
            <svg class="w-10 h-10" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
            </svg>
          </div>
          <h3 class="text-xl font-bold text-gray-800 mb-2 group-hover:text-indigo-600 transition-colors">
            点击或拖拽视频文件到此处
          </h3>
          <p class="text-gray-500">支持 MP4, WebM, OGG 等常见视频格式</p>
        </div>

        <!-- Editor Area -->
        <div v-else class="video-mobile-editor grid grid-cols-1 lg:grid-cols-12 gap-8">
          <!-- Left: Configuration Panel -->
          <div class="lg:col-span-4 space-y-6">
            <div class="video-mobile-controls bg-gray-50 rounded-xl p-6 border border-gray-100 sticky top-4">
              <h3 class="text-lg font-semibold text-gray-800 mb-6 flex items-center">
                <span class="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-600 flex items-center justify-center mr-3">
                  <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                      d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
                  </svg>
                </span>
                操作面板
              </h3>

              <!-- File Info -->
              <div class="bg-white rounded-lg p-4 border border-gray-200 mb-6">
                <div class="flex items-center space-x-3">
                  <div class="w-10 h-10 bg-indigo-50 rounded-lg flex items-center justify-center text-indigo-600">
                    <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                        d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                    </svg>
                  </div>
                  <div class="overflow-hidden flex-1">
                    <div class="text-sm font-medium text-gray-800 truncate">{{ videoFile?.name }}</div>
                    <div class="text-xs text-gray-500">{{ (videoFile?.size ? videoFile.size / 1024 / 1024 : 0).toFixed(2) }}
                      MB</div>
                  </div>
                  <button type="button" @click="fileInput?.click()" :disabled="isBusy" class="text-xs text-indigo-600 hover:text-indigo-800">
                    更换
                  </button>
                  <input type="file" ref="fileInput" class="hidden" accept="video/*" @change="handleFileChange" />
                </div>
              </div>

              <!-- Controls -->
              <div class="space-y-4">
                <button type="button" @click="captureCurrentFrame" :disabled="isBusy || !duration"
                  class="w-full py-3 px-4 bg-brand hover:bg-brand-hover text-white font-medium rounded-xl transition-colors flex items-center justify-center disabled:opacity-60">
                  <svg class="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                      d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                      d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
                  </svg>
                  截图当前帧
                </button>

                <div class="bg-white p-4 rounded-xl border border-gray-200">
                  <div class="flex justify-between items-center mb-4">
                    <h4 class="font-medium text-gray-700 text-sm">智能抽帧设置</h4>
                    <label class="relative inline-flex items-center cursor-pointer">
                      <input type="checkbox" v-model="showAutoExtract" aria-label="显示智能抽帧设置" :disabled="isBusy" class="sr-only peer">
                      <div
                        class="w-9 h-5 bg-gray-200 peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-indigo-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-600">
                      </div>
                    </label>
                  </div>

                  <div v-if="showAutoExtract" class="space-y-4 animate-fade-in">
                    <div>
                      <label class="block text-xs font-medium text-gray-500 mb-2">提取模式</label>
                      <div class="flex rounded-lg shadow-sm">
                        <button type="button" @click="extractMode = 'count'"
                          :class="{ 'bg-indigo-50 text-indigo-600 border-indigo-200': extractMode === 'count', 'bg-white text-gray-600 hover:bg-gray-50 border-gray-200': extractMode !== 'count' }"
                          class="flex-1 px-3 py-2 text-xs font-medium border rounded-l-lg transition-colors">
                          按数量
                        </button>
                        <button type="button" @click="extractMode = 'interval'"
                          :class="{ 'bg-indigo-50 text-indigo-600 border-indigo-200': extractMode === 'interval', 'bg-white text-gray-600 hover:bg-gray-50 border-gray-200': extractMode !== 'interval' }"
                          class="flex-1 px-3 py-2 text-xs font-medium border-t border-b border-r rounded-r-lg transition-colors">
                          按间隔
                        </button>
                      </div>
                    </div>

                    <div>
                      <label v-if="extractMode === 'count'" class="block text-xs font-medium text-gray-500 mb-2">提取数量
                        (张)</label>
                      <label v-else class="block text-xs font-medium text-gray-500 mb-2">时间间隔 (秒)</label>

                      <input v-if="extractMode === 'count'" type="number" v-model="extractCount" min="1" max="100"
                        class="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-shadow" />
                      <input v-else type="number" v-model="extractInterval" min="0.1" step="0.5"
                        class="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-shadow" />
                    </div>

                    <button type="button" @click="startAutoExtract" :disabled="isBusy || !duration"
                      class="w-full py-2 px-4 bg-indigo-50 text-indigo-600 hover:bg-indigo-100 font-medium rounded-lg transition-colors text-sm border border-indigo-200">
                      开始提取
                    </button>
                  </div>
                </div>

                <!-- Frame Stepping -->
                <div class="bg-white p-4 rounded-xl border border-gray-200">
                  <h4 class="font-medium text-gray-700 text-sm mb-3">微调控制</h4>
                  <div class="grid grid-cols-4 gap-2">
                    <button @click="stepFrame(-5)" title="后退5帧"
                      class="p-2 text-gray-600 bg-gray-50 hover:bg-gray-100 rounded-lg border border-gray-200 transition-colors flex justify-center">
                      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                          d="M11 19l-7-7 7-7m8 14l-7-7 7-7" />
                      </svg>
                    </button>
                    <button @click="stepFrame(-1)" title="上一帧"
                      class="p-2 text-gray-600 bg-gray-50 hover:bg-gray-100 rounded-lg border border-gray-200 transition-colors flex justify-center">
                      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7" />
                      </svg>
                    </button>
                    <button @click="stepFrame(1)" title="下一帧"
                      class="p-2 text-gray-600 bg-gray-50 hover:bg-gray-100 rounded-lg border border-gray-200 transition-colors flex justify-center">
                      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7" />
                      </svg>
                    </button>
                    <button @click="stepFrame(5)" title="前进5帧"
                      class="p-2 text-gray-600 bg-gray-50 hover:bg-gray-100 rounded-lg border border-gray-200 transition-colors flex justify-center">
                      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                          d="M13 5l7 7-7 7M5 5l7 7-7 7" />
                      </svg>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Right: Preview & Results -->
          <div class="lg:col-span-8 space-y-6">
            <!-- Video Player -->
            <div
              class="border border-gray-200 rounded-xl overflow-hidden bg-black shadow-sm flex items-center justify-center relative group">
              <video :key="videoUrl" ref="videoRef" :src="videoUrl" :controls="!isExtracting && !isCapturing" class="w-full max-h-[600px]" @timeupdate="handleTimeUpdate"
                @loadedmetadata="handleLoadedMetadata"></video>

              <!-- Processing Overlay -->
              <div v-if="isExtracting"
                class="absolute inset-0 bg-black/70 flex flex-col items-center justify-center text-white z-20 backdrop-blur-sm">
                <div class="text-xl font-bold mb-3">正在智能提取画面...</div>
                <div class="w-64 max-w-[80%] h-2 bg-gray-700 rounded-full overflow-hidden">
                  <div class="h-full bg-gradient-to-r from-indigo-500 to-pink-500 transition-all duration-300"
                    :style="{ width: `${extractProgress}%` }">
                  </div>
                </div>
                <div class="mt-3 text-sm text-gray-300 font-mono" role="status">{{ extractProgress }}%</div>
                <button type="button" class="mt-3 px-4 py-2 rounded-lg border border-gray-300 text-white"
                  @click="cancelExtraction">取消抽帧</button>
              </div>
            </div>

            <!-- Screenshots Grid -->
            <div class="bg-white rounded-xl border border-gray-200 overflow-hidden">
              <div class="p-4 border-b border-gray-100 bg-gray-50 flex justify-between items-center">
                <div class="video-mobile-actions flex items-center space-x-2">
                  <h3 class="font-semibold text-gray-700">截图列表</h3>
                  <span class="px-2 py-0.5 bg-gray-200 text-gray-600 text-xs rounded-full">{{ screenshots.length }}</span>
                </div>
                <button v-if="screenshots.length > 0" type="button" @click="downloadAll" :disabled="isBusy"
                  class="text-xs font-medium text-indigo-600 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 px-3 py-1.5 rounded-lg border border-indigo-100 transition-colors flex items-center">
                  <svg class="w-3.5 h-3.5 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                      d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                  </svg>
                  {{ isPackaging ? '正在打包…' : '打包下载' }}
                </button>
              </div>

              <div class="p-4 min-h-[200px]">
                <p v-if="extractionStatus" class="mb-3 text-sm text-gray-600" role="status">{{ extractionStatus }}</p>
                <div v-if="screenshots.length === 0" class="flex flex-col items-center justify-center py-12 text-gray-400">
                  <svg class="w-12 h-12 mb-3 text-gray-200" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                      d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  <p>暂无截图</p>
                  <p class="text-xs mt-1">点击"截图当前帧"按钮保存画面</p>
                </div>

                <div v-else class="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                  <div v-for="(shot, index) in screenshots" :key="shot.url"
                    class="group bg-gray-50 rounded-lg border border-gray-100 overflow-hidden hover:shadow-md transition-all relative">
                    <button type="button" :disabled="isBusy" :aria-label="`下载第 ${index + 1} 张截图预览`"
                      class="block w-full aspect-video bg-gray-200 overflow-hidden" @click="downloadImage(shot)">
                      <img :src="shot.url" :alt="`视频在 ${formatTime(shot.time)} 的截图`" loading="lazy" class="w-full h-full object-contain" />
                    </button>
                    <div class="p-2 flex items-center justify-between">
                      <span class="text-xs font-mono text-gray-500">{{ formatTime(shot.time) }}</span>
                      <button type="button" @click="downloadImage(shot)" :disabled="isBusy" :aria-label="`下载第 ${index + 1} 张截图`"
                        class="text-gray-400 hover:text-indigo-600 transition-colors" title="下载">
                        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                            d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                        </svg>
                      </button>
                    </div>
                    <button type="button" @click="removeScreenshot(index)" :disabled="isBusy" :aria-label="`删除第 ${index + 1} 张截图`"
                      class="video-frame-remove absolute top-1 right-1 bg-red-500/80 hover:bg-red-500 text-white rounded-full w-5 h-5 flex items-center justify-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-all shadow-sm backdrop-blur-sm">
                      <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Usage Instructions -->
        <div class="bg-white rounded-xl p-6 shadow-sm border border-gray-100 mt-8">
          <h3 class="video-mobile-actions text-lg font-semibold text-gray-800 mb-4 flex items-center gap-2">
            <svg class="w-5 h-5 text-indigo-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            使用说明
          </h3>
          <div class="grid grid-cols-1 md:grid-cols-3 gap-6 text-sm text-gray-600">
            <div class="space-y-2">
              <h4 class="font-medium text-gray-900">1. 上传视频</h4>
              <p>支持 MP4, WebM, OGG 等常见格式。文件处理完全在本地进行，保护隐私。</p>
            </div>
            <div class="space-y-2">
              <h4 class="font-medium text-gray-900">2. 提取画面</h4>
              <p>可手动截图当前帧，或使用智能抽帧功能批量提取指定数量或间隔的画面。</p>
            </div>
            <div class="space-y-2">
              <h4 class="font-medium text-gray-900">3. 保存结果</h4>
              <p>支持单张图片下载，或将所有截图打包为 ZIP 文件批量下载。</p>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Hidden Canvas for Processing -->
    <canvas ref="canvasRef" class="hidden"></canvas>
    
    <ToolsRecommend :currentPath="route.path" />
  </div>
</template>

<style scoped>
@media (hover: none), (pointer: coarse) {
  .video-frame-remove {
    min-width: 44px;
    min-height: 44px;
    opacity: 1;
  }
}

@keyframes fadeIn {
  from {
    opacity: 0;
    transform: translateY(-10px);
  }

  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.animate-fade-in {
  animation: fadeIn 0.3s ease-out;
}
</style>

<style scoped src="../Shared/videoMobile.css"></style>
