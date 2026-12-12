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
        <!-- 标题区域 -->
        <div class="text-center mb-8">
          <h1 class="pdf-workspace-title text-4xl font-bold mb-3 text-gray-800">{{ $ensureFreeToolTitle(info.title) }}</h1>
          <p class="text-gray-500 text-sm">{{ info.subtitle }}</p>
        </div>

        <!-- 上传区域 -->
        <div v-if="!file">
          <div
            class="pdf-upload-area relative border-2 border-dashed rounded-xl min-h-[240px] flex flex-col items-center justify-center transition-all duration-300"
            :class="isDragging ? 'border-brand bg-brand-soft scale-[1.02]' : 'border-gray-200 hover:border-brand hover:bg-gray-50'"
            @drop.prevent="handleDrop" @dragover.prevent="isDragging = true" @dragleave.prevent="isDragging = false">
            <input type="file" aria-label="选择 PDF 文件" accept=".pdf,application/pdf"
              class="absolute inset-0 w-full h-full opacity-0 cursor-pointer" @change="handleFileInputChange" />

            <div class="text-center px-4">
              <div class="w-16 h-16 mb-4 rounded-full bg-brand-soft flex items-center justify-center mx-auto">
                <svg class="w-8 h-8 text-brand" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                    d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
                </svg>
              </div>
              <div class="text-lg font-medium text-gray-700 mb-2">点击或拖拽PDF文件到这里</div>
              <p class="text-sm text-gray-400">单个文件最大 100MB</p>
              <p class="text-xs text-gray-400 mt-1">支持 PDF 格式</p>
            </div>
          </div>
        </div>

        <!-- 编辑区域 -->
        <div v-else class="flex flex-col lg:flex-row gap-8 pdf-editor-layout">
          <!-- 左侧预览 -->
          <div
            class="pdf-editor-main flex-1 bg-gray-50 rounded-xl p-4 flex flex-col items-center justify-center min-h-[400px] relative overflow-hidden">
            <div v-if="rendering" role="status" aria-label="正在渲染 PDF" class="absolute inset-0 flex items-center justify-center bg-gray-50 z-10">
              <div class="animate-spin rounded-full h-8 w-8 border-b-2 border-brand"></div>
            </div>
            <p v-if="previewError" role="alert" class="text-center text-sm text-red-600">{{ previewError }}</p>
            <div v-show="!previewError" class="relative shadow-lg max-w-full">
              <canvas ref="pdfPreviewCanvas" aria-label="PDF 页面预览" class="max-w-full h-auto block"></canvas>
              <canvas ref="watermarkPreviewCanvas" aria-label="水印预览"
                class="absolute inset-0 w-full h-full pointer-events-none"></canvas>
            </div>
            <div v-if="totalPages" class="mt-4 flex gap-4 items-center pdf-pagination">
              <button @click="changePage(-1)" :disabled="rendering || currentPage <= 1"
                class="px-3 py-1 bg-white border rounded text-sm disabled:opacity-50">上一页</button>
              <span class="text-sm text-gray-600">第 {{ currentPage }} / {{ totalPages }} 页</span>
              <button @click="changePage(1)" :disabled="rendering || currentPage >= totalPages"
                class="px-3 py-1 bg-white border rounded text-sm disabled:opacity-50">下一页</button>
            </div>
          </div>

          <!-- 右侧设置 -->
          <div class="pdf-editor-sidebar w-full lg:w-80 space-y-6">
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-2">水印文字</label>
              <el-input v-model="settings.text" aria-label="水印文字" placeholder="请输入水印文字" />
            </div>

            <div>
              <label class="block text-sm font-medium text-gray-700 mb-2">字体大小 ({{ settings.size }}px)</label>
              <el-slider v-model="settings.size" aria-label="字体大小" :min="10" :max="200" />
            </div>

            <div>
              <label class="block text-sm font-medium text-gray-700 mb-2">透明度 ({{ settings.opacity }})</label>
              <el-slider v-model="settings.opacity" aria-label="透明度" :min="0" :max="1" :step="0.1" />
            </div>

            <div>
              <label class="block text-sm font-medium text-gray-700 mb-2">旋转角度 ({{ settings.rotate }}°)</label>
              <el-slider v-model="settings.rotate" aria-label="旋转角度" :min="-180" :max="180" />
            </div>

            <div>
              <label class="block text-sm font-medium text-gray-700 mb-2">颜色</label>
              <el-color-picker v-model="settings.color" show-alpha />
            </div>

            <div>
              <label class="block text-sm font-medium text-gray-700 mb-2">布局模式</label>
              <el-radio-group v-model="settings.layout">
                <el-radio value="center">居中</el-radio>
                <el-radio value="tile">平铺</el-radio>
              </el-radio-group>
            </div>

            <div class="pt-4 space-y-3">
              <el-button type="primary" class="w-full" :loading="processing" :disabled="rendering || !!previewError || !totalPages" @click="processWatermark">
                添加水印并下载
              </el-button>
              <el-button class="w-full" :disabled="processing" @click="clearFile">
                重新上传
              </el-button>
            </div>
          </div>
        </div>
      </div>

      <!-- 功能说明区域 -->
      <div class="bg-white rounded-xl p-8 mb-4 shadow-sm pdf-workspace-panel">
        <!-- 功能特点 -->
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          <div v-for="feature in features" :key="feature.title"
            class="bg-gray-50 p-6 rounded-xl hover:shadow-sm transition-shadow">
            <div class="w-10 h-10 bg-brand-soft rounded-lg flex items-center justify-center text-brand mb-4">
              <svg v-if="feature.icon === 'Edit'" class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                  d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
              </svg>
              <svg v-else-if="feature.icon === 'Preview'" class="w-6 h-6" fill="none" stroke="currentColor"
                viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                  d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                  d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
              </svg>
              <svg v-else-if="feature.icon === 'Language'" class="w-6 h-6" fill="none" stroke="currentColor"
                viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                  d="M3 5h12M9 3v2m1.048 9.5A18.022 18.022 0 016.412 9m6.088 9h7M11 21l5-10 5 10M12.751 5C11.783 10.77 8.07 15.61 3 18.129" />
              </svg>
              <svg v-else class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                  d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
            </div>
            <h3 class="font-bold text-gray-900 mb-2">{{ feature.title }}</h3>
            <p class="text-sm text-gray-500 leading-relaxed">{{ feature.desc }}</p>
          </div>
        </div>

        <!-- 常见问题 -->
        <div class="mt-12">
          <h3 class="text-xl font-bold text-gray-900 mb-6 flex items-center">
            <svg class="w-6 h-6 text-brand mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            常见问题
          </h3>
          <div class="space-y-4">
            <div v-for="(faq, index) in faqs" :key="index" class="bg-gray-50 rounded-lg p-5 border border-gray-100">
              <h4 class="font-bold text-gray-800 mb-2">{{ faq.question }}</h4>
              <p class="text-sm text-gray-600">{{ faq.answer }}</p>
            </div>
          </div>
        </div>

        <!-- 使用说明 -->
        <UsageGuide :steps="guideSteps" :notes="guideNotes" />
      </div>

      <!-- 工具推荐 -->
      <ToolsRecommend :currentPath="route.path" />
    </div>
  </div>
</template>

<script setup lang="ts">
import '@/components/Tools/PdfCompress/pdfWorkspaceResponsive.css'
import { ref, reactive, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'
import { getPdfFileError, getPdfVisiblePageBox, ensurePdfLibRuntime } from '@/utils/pdf'
import { usePdfEditorPreview } from '@/composables/usePdfEditorPreview'
import { encodeImageCanvas } from '@/utils/imageFormatConversion'
import { downloadMediaBlob } from '@/utils/mediaArchive'
import type { PDFImage } from 'pdf-lib'
import { createPdfWatermarkCanvas, drawPdfWatermark, type PdfWatermarkSettings } from '@/utils/pdfWatermarkLayout'
import ToolsRecommend from '@/components/Common/ToolsRecommend.vue'
import UsageGuide from '@/components/Common/UsageGuide.vue'

const route = useRoute()

const info = reactive({
  title: "PDF添加水印",
  subtitle: "免费在线PDF添加水印工具，支持自定义文字、大小、颜色、透明度和旋转角度，支持中文，本地处理更安全。"
})

const features = [
  {
    icon: 'Edit',
    title: '自定义设置',
    desc: '支持自定义水印文字、大小、颜色、透明度和旋转角度，满足个性化需求'
  },
  {
    icon: 'Preview',
    title: '实时预览',
    desc: '所见即所得的实时预览功能，让您在生成前就能精确把控水印效果'
  },
  {
    icon: 'Language',
    title: '中文支持',
    desc: '完美支持中文水印，解决了传统工具中文乱码的问题，字体清晰美观'
  },
  {
    icon: 'Lock',
    title: '安全隐私',
    desc: '所有处理都在浏览器本地完成，文件无需上传服务器，确保您的文档安全'
  }
]

const faqs = [
  {
    question: '添加水印是免费的吗？',
    answer: '是的，本工具完全免费，没有任何使用限制。'
  },
  {
    question: '支持批量处理吗？',
    answer: '目前版本仅支持单文件处理，我们正在开发批量处理功能，敬请期待。'
  },
  {
    question: '水印会覆盖原有内容吗？',
    answer: '水印默认添加在页面最上层，通过设置透明度，可以实现不遮挡原有内容的效果。'
  }
]

const isDragging = ref(false)
const processing = ref(false)
const pdfPreviewCanvas = ref<HTMLCanvasElement | null>(null)
const watermarkPreviewCanvas = ref<HTMLCanvasElement | null>(null)
const { file, rendering, previewError, currentPage, totalPages, previewPage, previewScale, loadFile, changePage, clearFile } =
  usePdfEditorPreview(pdfPreviewCanvas)

const settings = reactive<PdfWatermarkSettings>({
  text: 'UIED Tools',
  size: 50,
  opacity: 0.5,
  rotate: -45,
  color: '#FF0000',
  layout: 'center'
})

const guideSteps = [
  { title: '上传PDF文件', description: '点击上传区域或直接拖拽PDF文件到指定区域，文件大小限制为100MB。' },
  { title: '设置水印样式', description: '在右侧设置面板中调整水印文字、大小、透明度、旋转角度和颜色。' },
  { title: '生成并下载', description: '点击“添加水印并下载”按钮，系统将自动处理并在处理完成后下载带水印的PDF文件。' }
]

const guideNotes = [
  '建议上传未加密的PDF文件，加密文件可能无法正常处理。',
  '水印将添加到每一页，可选择居中或平铺布局。'
]

/**
 * 校验并读取拖入的首个 PDF 文件。
 * @param e 拖拽事件
 */
const handleDrop = (e: DragEvent) => {
  isDragging.value = false
  const droppedFiles = e.dataTransfer?.files
  if (droppedFiles && droppedFiles.length > 0) {
    const droppedFile = droppedFiles[0]
    const err = getPdfFileError(droppedFile, 100)
    if (err) {
      ElMessage.error(err)
      return
    }
    void loadFile(droppedFile)
  }
}

/**
 * 校验并读取文件选择器中的 PDF 文件。
 * @param e 文件选择事件
 */
const handleFileInputChange = (e: Event) => {
  const target = e.target as HTMLInputElement
  if (target.files && target.files.length > 0) {
    const f = target.files[0]
    const err = getPdfFileError(f, 100)
    if (err) {
      ElMessage.error(err)
      target.value = ''
      return
    }
    void loadFile(f)
    target.value = ''
  }
}

/**
 * 使用导出共用布局绘制预览，映射 PDF 的裁剪框和页面旋转。
 */
const renderWatermarkPreview = () => {
  const canvas = watermarkPreviewCanvas.value
  const page = previewPage.value
  if (!canvas || !page || !pdfPreviewCanvas.value) return
  canvas.width = pdfPreviewCanvas.value.width
  canvas.height = pdfPreviewCanvas.value.height
  const context = canvas.getContext('2d')
  if (!context) return
  const viewport = page.getViewport({ scale: previewScale.value })
  const [left, bottom, right, top] = page.view
  context.transform(...viewport.transform as [number, number, number, number, number, number])
  context.translate(left, top)
  context.scale(1, -1)
  drawPdfWatermark(context, right - left, top - bottom, settings)
}

watch([settings, previewPage], renderWatermarkPreview, { flush: 'post' })

/** 对同尺寸页面复用一份水印图片，离开页面时废弃旧导出。 */
async function processWatermark() {
  const sourceFile = file.value
  if (!sourceFile || processing.value || rendering.value || previewError.value || !totalPages.value) return
  const watermarkSettings = { ...settings }
  processing.value = true
  try {
    const { PDFDocument } = await ensurePdfLibRuntime()
    if (file.value !== sourceFile) return
    const pdf = await PDFDocument.load(await sourceFile.arrayBuffer())
    const images = new Map<string, PDFImage>()

    for (const page of pdf.getPages()) {
      if (file.value !== sourceFile) return
      const { x, y, width, height } = getPdfVisiblePageBox(page)
      const key = `${width}/${height}`
      let watermarkImage = images.get(key)
      if (!watermarkImage) {
        const canvas = createPdfWatermarkCanvas(width, height, watermarkSettings, 2)
        try {
          const png = await encodeImageCanvas(canvas, 'png', 1)
          if (file.value !== sourceFile) return
          watermarkImage = await pdf.embedPng(await png.arrayBuffer())
          images.set(key, watermarkImage)
        } finally {
          canvas.width = 1
          canvas.height = 1
        }
      }
      page.drawImage(watermarkImage, { x, y, width, height })
    }

    const pdfBytes = await pdf.save()
    if (file.value !== sourceFile) return
    downloadMediaBlob(new Blob([pdfBytes as BlobPart], { type: 'application/pdf' }), `watermarked_${sourceFile.name}`)
    ElMessage.success('水印添加成功')
  } catch {
    if (file.value === sourceFile) ElMessage.error('添加水印失败，请重试')
  } finally {
    processing.value = false
  }
}
</script>

<style scoped>
/* Add any specific styles here */
</style>
