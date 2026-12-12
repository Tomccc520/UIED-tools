<!--
/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026.1.27
 */
-->

<template>
  <div class="min-h-screen pdf-workspace">
    <div class="mx-auto">
      <!-- 主要内容区域 -->
      <div class="bg-white rounded-xl p-8 mb-4 shadow-sm pdf-workspace-panel">
        <!-- 更新标题样式 -->
        <div class="text-center mb-8 relative">
          <h1 class="pdf-workspace-title text-4xl font-bold mb-3 relative inline-flex flex-col items-center">
            <div class="relative px-12 pdf-workspace-title-inner">
              <span class="text-gray-800 hover:text-gray-600 transition-colors duration-300">{{ $ensureFreeToolTitle(info.title) }}</span>
            </div>
          </h1>
          <p class="text-gray-500 text-sm mt-6">{{ info.subtitle }}</p>
        </div>

        <FileUploadZone
          title="选择或拖入 PDF"
          description="批量转成 PNG，每份 PDF 单独打包"
          :hint="`每批最多 ${MAX_FILES} 份，单份 ${MAX_FILE_MB} MB、${MAX_PAGES} 页以内`"
          aria-label="选择 PDF 文件"
          accept="application/pdf,.pdf" multiple :size="files.length ? 'compact' : 'default'"
          :disabled="converting" @files="addFiles"
        />

        <!-- 文件列表和选项 -->
        <template v-if="files.length > 0">
          <!-- 文件列表 -->
          <div class="mt-6 mb-6">
            <div class="flex justify-between items-center mb-4 pdf-file-summary">
              <div class="flex items-center gap-4">
                <h2 class="text-lg font-medium">已选择的文件</h2>
                <span class="text-sm text-gray-500 bg-gray-100 px-3 py-1 rounded-full">
                  {{ files.length }} 个文件
                </span>
              </div>
              <button @click="clearFiles" class="text-sm text-gray-500 hover:text-red-500 transition-colors"
                :disabled="converting">
                清空队列
              </button>
            </div>

            <div class="grid grid-cols-1 gap-4">
              <div v-for="(file, index) in files" :key="index"
                class="relative group bg-white rounded-lg border border-gray-200 p-4 hover:shadow-md transition-all">
                <div class="flex items-center justify-between gap-3">
                  <div class="flex items-center space-x-3 min-w-0">
                    <svg class="w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"
                        d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                    <div>
                      <p class="text-sm text-gray-700 pdf-file-name">{{ file.name }}</p>
                      <p class="text-xs text-gray-500">{{ formatFileSize(file.size) }}</p>
                    </div>
                  </div>
                  <button @click="removeFile(index)" :aria-label="`移除 ${file.name}`"
                    class="text-gray-400 hover:text-red-500 p-1.5 rounded-full hover:bg-red-50 transition-colors"
                    :disabled="converting">
                    <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"
                        d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- 转换选项 -->
          <div class="mb-6">
            <h2 class="text-lg font-medium mb-4">转换选项</h2>
            <div class="bg-white rounded-lg border border-gray-200 p-4">
              <h3 class="font-medium mb-2">图片质量</h3>
              <div class="flex flex-wrap gap-2">
                <button class="min-w-24 py-1 px-3 rounded border text-sm font-medium transition-colors" :class="[
                  quality === 150
                    ? 'bg-brand border-brand text-white'
                    : 'border-gray-300 text-gray-600 hover:border-brand hover:text-brand'
                ]" :disabled="converting" @click="quality = 150">
                  普通 (150dpi)
                </button>
                <button class="min-w-24 py-1 px-3 rounded border text-sm font-medium transition-colors" :class="[
                  quality === 300
                    ? 'bg-brand border-brand text-white'
                    : 'border-gray-300 text-gray-600 hover:border-brand hover:text-brand'
                ]" :disabled="converting" @click="quality = 300">
                  高清 (300dpi)
                </button>
              </div>
            </div>
          </div>

          <!-- 转换按钮 -->
          <div class="text-center mb-8">
            <button type="button" @click="startConversion" :disabled="converting"
              class="bg-brand hover:bg-brand-hover text-white px-8 py-3 rounded-lg font-medium shadow-sm hover:shadow disabled:opacity-50 disabled:cursor-not-allowed transition-all">
              <span class="flex items-center justify-center">
                {{ converting ? '转换中…' : '开始转换' }}
              </span>
            </button>
            <button v-if="converting" type="button" class="ml-3 px-4 py-3 rounded-lg border border-gray-200"
              :disabled="cancelling" @click="cancelConversion">取消转换</button>
            <p v-if="conversionStatus" class="mt-3 text-sm text-gray-600 break-words" role="status">{{ conversionStatus }}</p>
          </div>
        </template>
      </div>

      <!-- 功能说明区域 -->
      <div class="bg-white rounded-xl p-8 mb-4 shadow-sm pdf-workspace-panel">
        <!-- 功能点 -->
        <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div class="bg-white p-4 rounded-lg border border-gray-100">
            <div class="flex items-start space-x-3">
              <svg class="w-5 h-5 text-brand mt-0.5 flex-shrink-0" fill="none" stroke="currentColor"
                viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
              </svg>
              <div>
                <h3 class="font-medium text-gray-900 mb-1">本地处理</h3>
                <p class="text-sm text-gray-500 leading-relaxed">浏览器本地转换，无需上传服务器，快速安全，保护文件隐私</p>
              </div>
            </div>
          </div>
          <div class="bg-white p-4 rounded-lg border border-gray-100">
            <div class="flex items-start space-x-3">
              <svg class="w-5 h-5 text-brand mt-0.5 flex-shrink-0" fill="none" stroke="currentColor"
                viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
              </svg>
              <div>
                <h3 class="font-medium text-gray-900 mb-1">高清图片</h3>
                <p class="text-sm text-gray-500 leading-relaxed">支持最高300dpi输出，清晰还原文档内容，满足专业打印需求</p>
              </div>
            </div>
          </div>
          <div class="bg-white p-4 rounded-lg border border-gray-100">
            <div class="flex items-start space-x-3">
              <svg class="w-5 h-5 text-brand mt-0.5 flex-shrink-0" fill="none" stroke="currentColor"
                viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
              </svg>
              <div>
                <h3 class="font-medium text-gray-900 mb-1">批量转换</h3>
                <p class="text-sm text-gray-500 leading-relaxed">支持多个PDF同时处理，自动打包下载，提高文档处理效率</p>
              </div>
            </div>
          </div>
        </div>

        <!-- 适用场景说明 -->
        <div class="mt-8 bg-gray-50 rounded-lg p-6">
          <h2 class="text-lg font-medium text-gray-900 mb-4">适用场景</h2>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div class="flex items-start space-x-2">
              <svg class="w-4 h-4 text-green-500 mt-1 flex-shrink-0" fill="none" stroke="currentColor"
                viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
              </svg>
              <p class="text-sm text-gray-600">学生：将PDF课件转为图片，方便在手机上阅读和分享</p>
            </div>
            <div class="flex items-start space-x-2">
              <svg class="w-4 h-4 text-green-500 mt-1 flex-shrink-0" fill="none" stroke="currentColor"
                viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
              </svg>
              <p class="text-sm text-gray-600">办公：将PDF文档转为高清图片，便于在社交媒体分享</p>
            </div>
            <div class="flex items-start space-x-2">
              <svg class="w-4 h-4 text-green-500 mt-1 flex-shrink-0" fill="none" stroke="currentColor"
                viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
              </svg>
              <p class="text-sm text-gray-600">设计：将PDF设计稿转为图片，方便客户预览和反馈</p>
            </div>
            <div class="flex items-start space-x-2">
              <svg class="w-4 h-4 text-green-500 mt-1 flex-shrink-0" fill="none" stroke="currentColor"
                viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
              </svg>
              <p class="text-sm text-gray-600">日常：将PDF文档转为图片，便于存档和快速查看</p>
            </div>
          </div>
        </div>

        <!-- 常见问题解答 -->
        <div class="mt-8 bg-white rounded-lg p-6 border">
          <h2 class="text-lg font-medium text-gray-900 mb-6">常见问题解答</h2>
          <div class="space-y-6">
            <div class="border-b border-gray-100 pb-6">
              <h3 class="text-base font-medium text-gray-800 mb-2">这个工具需要付费吗？</h3>
              <p class="text-sm text-gray-600">完全免费，无需注册，没有次数限制。我们通过适度的广告展示来维持服务器运营，确保工具持续稳定运行。</p>
            </div>
            <div class="border-b border-gray-100 pb-6">
              <h3 class="text-base font-medium text-gray-800 mb-2">转换后的图片质量如何？</h3>
              <p class="text-sm text-gray-600">
                提供两种清晰度选择：普通模式(150dpi)适合屏幕显示和网页浏览，高清模式(300dpi)适合专业打印和细节展示。输出PNG格式图片，保证最佳显示效果。
              </p>
            </div>
            <div class="border-b border-gray-100 pb-6">
              <h3 class="text-base font-medium text-gray-800 mb-2">文件安全性如何保证？</h3>
              <p class="text-sm text-gray-600">所有文件均在您的浏览器本地处理，不会上传到服务器，确保文件安全和隐私。转换完成后自动打包下载，方便管理和使用。</p>
            </div>
            <div class="pb-6">
              <h3 class="text-base font-medium text-gray-800 mb-2">支持哪些PDF文件？</h3>
              <p class="text-sm text-gray-600">支持所有标准PDF文件，单个文件大小限制为500MB，页数不超过1000页。建议上传体积较小的文件以获得更快的转换速度。</p>
            </div>
          </div>
        </div>
      </div>

      <!-- 工具推荐 -->
      <ToolsRecommend :currentPath="route.path" />

      <!-- 使用说明 -->
      <UsageGuide :steps="guideSteps" :notes="guideNotes" />
    </div>
  </div>
</template>

<script setup lang="ts">
import '@/components/Tools/PdfCompress/pdfWorkspaceResponsive.css'
import { ref, onUnmounted } from 'vue'
import { ElMessage } from 'element-plus'
import { ensurePdfjsRuntime, getPdfFileError } from '@/utils/pdf'
import { formatFileSize } from '@/utils/file'
import { encodeImageCanvas, createConvertedImageNames } from '@/utils/imageFormatConversion'
import { buildMediaArchive, downloadMediaBlob } from '@/utils/mediaArchive'
import FileUploadZone from '@/components/Common/FileUploadZone.vue'
import type { RenderTask } from 'pdfjs-dist'
import ToolsRecommend from '@/components/Common/ToolsRecommend.vue'
import UsageGuide from '@/components/Common/UsageGuide.vue'
import { useRoute } from 'vue-router'

const route = useRoute()

/**
 * 组件配置信息
 */
const info = {
  title: "免费PDF转图片工具",
  subtitle: "在线将PDF文档转换为高清图片，支持批量处理，本地转换更安全"
}

const files = ref<File[]>([])
const quality = ref(150)
const converting = ref(false)
const conversionStatus = ref('')
const cancelling = ref(false)
let activeConversion: AbortController | null = null
let disposed = false
const MAX_FILES = 10
const MAX_FILE_MB = 500
const MAX_PAGES = 1000
const MAX_PAGE_PIXELS = 32_000_000

const guideSteps = [
  { title: '上传PDF文件', description: '点击上传区域或直接拖拽PDF文件到指定区域，支持批量上传。' },
  { title: '选择质量', description: '选择普通(150dpi)或高清(300dpi)图片质量。' },
  { title: '转换下载', description: '点击“开始转换”按钮，系统将自动转换并打包下载所有图片。' }
]

const guideNotes = [
  '转换过程完全在本地进行，不会消耗您的流量，也不会上传文件。',
  '单个文件限制500MB，页数不超过1000页。',
  '转换后的图片格式为PNG。'
]

/** 校验所有来源的文件，并保留选择次序，便于连续追加 PDF。 */
function addFiles(incoming: File[]) {
  if (converting.value) return
  for (const file of incoming) {
    const error = getPdfFileError(file, MAX_FILE_MB)
    if (error) {
      ElMessage.error(`文件「${file.name}」${error}`)
      continue
    }
    if (files.value.length >= MAX_FILES) {
      ElMessage.warning(`每批最多选择 ${MAX_FILES} 份 PDF`)
      break
    }
    files.value.push(file)
  }
}

/** 从待转换队列移除指定项。 */
function removeFile(index: number) {
  if (!converting.value) files.value.splice(index, 1)
}

/** 清空待转换文件和当前提示。 */
function clearFiles() {
  if (converting.value) return
  files.value = []
  conversionStatus.value = ''
}

/** 请求取消；PDF.js 会立即销毁当前文档和渲染任务。 */
function cancelConversion() {
  if (!activeConversion || cancelling.value) return
  cancelling.value = true
  conversionStatus.value = '正在取消转换…'
  activeConversion.abort()
}

/** 逐份处理快照中的文件，保留先完成的下载，并继续处理损坏文件之后的文件。 */
async function startConversion() {
  if (converting.value || !files.value.length || disposed) return
  const selectedFiles = [...files.value]
  const selectedDpi = quality.value
  const archiveNames = createConvertedImageNames(selectedFiles.map(file => ({ name: file.name, format: 'png' })))
  const controller = new AbortController()
  activeConversion = controller
  const signal = controller.signal
  let completed = 0
  const failures: string[] = []
  converting.value = true
  try {
    for (const [index, file] of selectedFiles.entries()) {
      if (signal.aborted) break
      const fileLabel = `文件 ${index + 1}/${selectedFiles.length}`
      conversionStatus.value = `${fileLabel} · 正在读取`
      try {
        const zip = await convertPdfToImages(file, selectedDpi, signal, fileLabel)
        if (signal.aborted) break
        downloadMediaBlob(zip, `${archiveNames[index].slice(0, -4)}_转换结果.zip`)
        completed++
      } catch (error) {
        if (signal.aborted) break
        const reason = error instanceof Error && error.name === 'PasswordException' ? '文件有打开密码'
          : error instanceof Error && error.name === 'PdfToImagesLimit' ? error.message
            : '无法读取或渲染 PDF'
        failures.push(`${file.name}（${reason}）`)
      }
    }
    if (disposed) return
    if (signal.aborted) {
      conversionStatus.value = `已取消转换，已下载 ${completed} 份结果。`
    } else if (failures.length) {
      conversionStatus.value = `已下载 ${completed} 份。处理失败：${failures.join('、')}`
    } else {
      conversionStatus.value = `已转换并下载 ${completed} 份 PDF。`
    }
  } finally {
    activeConversion = null
    converting.value = false
    cancelling.value = false
  }
}

/** 用已知的输入限制描述浏览器无法安全渲染的页面或文档。 */
function conversionLimit(message: string) {
  const error = new Error(message)
  error.name = 'PdfToImagesLimit'
  return error
}

/** 逐页渲染并直接编码为 PNG Blob，结束时销毁当前文档和画布。 */
async function convertPdfToImages(file: File, dpi: number, signal: AbortSignal, fileLabel: string) {
  const runtime = await ensurePdfjsRuntime()
  signal.throwIfAborted()
  const bytes = await file.arrayBuffer()
  signal.throwIfAborted()
  const loadingTask = runtime.getDocument({ data: bytes })
  let rendering: RenderTask | undefined
  let destruction: Promise<void> | undefined
  const canvas = document.createElement('canvas')
  const entries: { name: string; blob: Blob }[] = []

  /** 停止当前绘制并关闭 PDF.js Worker，避免重复销毁。 */
  function stopPdf() {
    rendering?.cancel()
    destruction ??= loadingTask.destroy().catch(() => undefined)
  }
  signal.addEventListener('abort', stopPdf, { once: true })
  try {
    const pdf = await loadingTask.promise
    if (!pdf.numPages) throw conversionLimit('没有可转换的页面')
    if (pdf.numPages > MAX_PAGES) throw conversionLimit(`页数超过 ${MAX_PAGES} 页，请先拆分`)
    const stem = file.name.replace(/\.pdf$/i, '').replace(/[\\/\x00-\x1f]/g, '_') || 'PDF'
    for (let number = 1; number <= pdf.numPages; number++) {
      signal.throwIfAborted()
      conversionStatus.value = `${fileLabel} · 第 ${number}/${pdf.numPages} 页`
      const page = await pdf.getPage(number)
      signal.throwIfAborted()
      try {
        const viewport = page.getViewport({ scale: dpi / 72 })
        const width = Math.ceil(viewport.width)
        const height = Math.ceil(viewport.height)
        if (!(width > 0 && height > 0 && width * height <= MAX_PAGE_PIXELS)) {
          throw conversionLimit(`第 ${number} 页尺寸过大，请降低 DPI 或分割该页`)
        }
        canvas.width = width
        canvas.height = height
        const context = canvas.getContext('2d')
        if (!context) throw new Error('无法创建图片画布')
        rendering = page.render({ canvasContext: context, viewport })
        await rendering.promise
        signal.throwIfAborted()
        entries.push({ name: `${stem}_第${number}页.png`, blob: await encodeImageCanvas(canvas, 'png', 1) })
      } finally {
        rendering = undefined
        page.cleanup()
        canvas.width = 1
        canvas.height = 1
      }
    }
  } finally {
    signal.removeEventListener('abort', stopPdf)
    stopPdf()
    await destruction
  }
  signal.throwIfAborted()
  conversionStatus.value = `${fileLabel} · 正在打包 PNG`
  return buildMediaArchive(entries)
}

onUnmounted(() => {
  disposed = true
  activeConversion?.abort()
})
</script>

<style scoped>
.min-w-24 {
  min-width: 6rem;
}

/* 禁用图片拖动 */
img {
  user-select: none;
  -webkit-user-drag: none;
  -webkit-user-select: none;
  -moz-user-select: none;
  -ms-user-select: none;
}
</style>
