<!--
 * @file ImgFormat.vue
 * @description 图片格式转换工具，支持多种格式互转
 * @author UIED技术团队
 * @copyright UIED技术团队 (https://fsuied.com)
 * @createDate 2024-12-22
 *
 * 功能特性：
 * 1. 支持浏览器可读取图片转换为 JPEG、PNG、WebP
 * 2. 支持批量上传和处理
 * 3. 支持质量和大小调整
 * 4. 本地处理，保护图片隐私
 * 5. 支持实时预览和下载
-->

<script setup lang="ts">
/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2024-12-22
 */
import { ref, reactive, watch, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'
import FileUploadZone from '@/components/Common/FileUploadZone.vue'
import ToolsRecommend from '@/components/Common/ToolsRecommend.vue'
import { buildMediaArchive, downloadMediaBlob } from '@/utils/mediaArchive'
import { createConvertedImageNames, encodeImageCanvas, type ImageOutputFormat } from '@/utils/imageFormatConversion'

// Get current route
const route = useRoute()
let disposed = false

// 组件配置信息
const info = reactive({
  title: "免费图片格式转换",
  subtitle: "适合摄影师、设计师、市场运营、白领文员等各类职业使用的图片格式转换工具。批量上传浏览器可读取的图片，转换为 JPG、PNG 或 WebP 格式，适用更多场景。"
})

// 转换配置
const config = reactive({
  width: 0,
  height: 0,
  quality: 90,
  keepRatio: true,
  keepTransparency: true,
  outputFormat: 'jpg' as ImageOutputFormat
})

// 在 script setup 顶部添加类型定义
interface UploadFile {
  status: string;
  name: string;
  size: number;
  uid: string;
  url: string;
  raw: File;
}

// 修改 fileList 的类型声明
const fileList = ref<UploadFile[]>([])

// 状态管理
const isProcessing = ref(false) // 处理状态
const conversionStatus = ref('')
let nextFileId = 0
let activeConversion: AbortController | null = null
const MAX_FILES = 30
const processedFiles = ref<Map<string, { blob: Blob, url: string, format: ImageOutputFormat }>>(new Map()) // 处理后的文件

// 支持的格式
const supportedFormats = {
  input: ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'tiff', 'tif', 'gif'],
  output: ['jpg', 'png', 'webp']
}

// 功能特点
const features = [
  {
    title: '多格式转换',
    desc: '将浏览器可读取的图片转换为 JPG、PNG、WebP，满足常见导出需求',
    icon: 'M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10'
  },
  {
    title: '批量处理',
    desc: '一键批量转换多个图片，智能处理，高效便捷',
    icon: 'M4 5a2 2 0 012-2h4.586A2 2 0 0112 3.586L15.414 7A2 2 0 0116 8.414V19a2 2 0 01-2 2H6a2 2 0 01-2-2V5zm12 6a1 1 0 10-2 0v3a1 1 0 102 0v-3z'
  },
  {
    title: '本地处理',
    desc: '纯浏览器本地处理，无需上传服务器，确保文件安全',
    icon: 'M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z'
  },
  {
    title: '专业调节',
    desc: '支持调整图片质量、尺寸、透明度等参数，输出最佳效果',
    icon: 'M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4'
  },
  {
    title: '智能压缩',
    desc: '先进压缩算法，平衡图片质量与文件大小',
    icon: 'M13 10V3L4 14h7v7l9-11h-7z'
  },
  {
    title: '一键导出',
    desc: '支持单个下载和批量打包，快速获取处理结果',
    icon: 'M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4'
  }
]

// 使用场景
const usageScenarios = [
  '摄影后期：将浏览器可读取的照片转换为社交媒体适用的格式',
  '设计交付：快速转换设计稿格式，满足不同客户的交付要求',
  '内容创作：批量处理素材图片，优化尺寸和大小，提升发布效率',
  '文档处理：优化文档中的图片格式，减小文件体积，提升传输效率'
]

// 常见问题
const faqs = [
  {
    question: '支持哪些图片格式？',
    answer: '支持导出 JPG、PNG、WebP；输入图片需能够被当前浏览器读取。BMP、TIFF 不能作为导出格式，GIF 输入仅转换静态帧。若浏览器不支持目标编码，会明确提示失败。'
  },
  {
    question: '如何保证转换质量？',
    answer: '提供 1-100 的精确质量调节，可根据需求平衡图片质量与文件大小，智能优化转换效果。'
  },
  {
    question: '如何保持透明效果？',
    answer: '转换为 PNG、WebP 等支持透明通道的格式时，可开启"保持透明度"选项，完美保留原图透明效果。'
  },
  {
    question: '对文件大小有限制吗？',
    answer: '单个文件最大 20 MB，每批最多 30 张。如需处理更大文件，建议先进行压缩。'
  }
]

/** 点击或拖入统一入队，每张图片只创建一个原图预览地址。 */
function addFiles(incoming: File[]) {
  if (isProcessing.value || disposed) return
  for (const raw of incoming) {
    if (!validateFile(raw)) continue
    if (fileList.value.length >= MAX_FILES) {
      ElMessage.warning(`每批最多转换 ${MAX_FILES} 张图片`)
      break
    }
    fileList.value.push({ uid: String(++nextFileId), status: 'ready', raw, url: URL.createObjectURL(raw), name: raw.name, size: raw.size })
  }
}

/** 移除指定文件，同时释放原图和转换结果的地址。 */
function removeFile(file: UploadFile) {
  if (isProcessing.value) return
  URL.revokeObjectURL(file.url)
  const result = processedFiles.value.get(file.uid)
  if (result) URL.revokeObjectURL(result.url)
  processedFiles.value.delete(file.uid)
  fileList.value = fileList.value.filter(item => item.uid !== file.uid)
}

/** 按统一的参数快照逐张转换，旧任务被取消后不会再更新列表。 */
async function convertFormat() {
  if (isProcessing.value || disposed) return
  const batch = fileList.value.filter(file => file.status === 'ready' || file.status === 'error')
  if (!batch.length) {
    ElMessage.warning('没有需要转换的文件')
    return
  }
  const options = { ...config }
  const controller = new AbortController()
  const { signal } = controller
  activeConversion = controller
  isProcessing.value = true
  conversionStatus.value = ''
  let successCount = 0
  try {
    for (const file of batch) {
      if (signal.aborted) break
      file.status = 'processing'
      try {
        const blob = await convertImage(file, options, signal)
        if (signal.aborted) break
        processedFiles.value.set(file.uid, { blob, url: URL.createObjectURL(blob), format: options.outputFormat })
        file.status = 'success'
        successCount++
      } catch (error) {
        if (signal.aborted) break
        file.status = 'error'
        ElMessage.error(`处理文件 ${file.name} 失败：${error instanceof Error ? error.message : '请重试'}`)
      }
    }
    if (successCount > 0 && !signal.aborted) ElMessage.success(`成功转换 ${successCount} 个文件`)
  } finally {
    activeConversion = null
    isProcessing.value = false
  }
}

/** 汇总成功转换的结果与真实格式，并生成单张下载和 ZIP 共用的唯一文件名。 */
const getDownloadEntries = () => {
  const results = fileList.value.flatMap((file) => {
    const result = processedFiles.value.get(file.uid)
    return file.status === 'success' && result ? [{ ...result, uid: file.uid, name: file.name }] : []
  })
  const names = createConvertedImageNames(results)
  return results.map((result, index) => ({ ...result, name: names[index] }))
}

/** 使用真实的转换结果名称和 Blob 触发单张下载。 */
function downloadFile(file: Pick<UploadFile, 'uid'>) {
  const result = getDownloadEntries().find(entry => entry.uid === file.uid)
  if (result) downloadMediaBlob(result.blob, result.name)
  else ElMessage.error('文件未转换或转换失败')
}

/**
 * 下载所有转换后的图片
 */
const downloadAllImages = async () => {
  if (isProcessing.value || disposed) return
  try {
    isProcessing.value = true

    // 检查是否有文件需要下载
    const successFiles = getDownloadEntries()
    if (successFiles.length === 0) {
      ElMessage.warning('没有可下载的文件')
      return
    }

    // 如果只有一个文件，直接下载
    if (successFiles.length === 1) {
      downloadMediaBlob(successFiles[0].blob, successFiles[0].name)
      return
    }

    ElMessage.info('正在打包文件，请稍候...')
    const content = await buildMediaArchive(successFiles, 'converted_images')
    if (disposed) return
    downloadMediaBlob(content, `converted_images_${Date.now()}.zip`)
    ElMessage.success('文件打包下载成功')
  } catch (error) {
    console.error('打包下载失败:', error)
    if (!disposed) ElMessage.error('打包下载失败，请重试')
  } finally {
    isProcessing.value = false
  }
}

/** 清空队列，回收转换前后的所有对象地址。 */
function clearAll() {
  for (const file of fileList.value) URL.revokeObjectURL(file.url)
  for (const result of processedFiles.value.values()) URL.revokeObjectURL(result.url)
  fileList.value = []
  processedFiles.value.clear()
  conversionStatus.value = ''
}

/**
 * 格式化文件大小
 * @param size 文件大小（字节）
 */
const formatFileSize = (size: number) => {
  if (size < 1024) {
    return size + ' B'
  } else if (size < 1024 * 1024) {
    return (size / 1024).toFixed(2) + ' KB'
  } else {
    return (size / (1024 * 1024)).toFixed(2) + ' MB'
  }
}

// 获取状态类型
const getStatusType = (status: string) => {
  switch (status) {
    case 'success':
      return 'success'
    case 'error':
      return 'danger'
    case 'processing':
      return 'warning'
    default:
      return 'info'
  }
}

// 获取状态文本
const getStatusText = (status: string) => {
  switch (status) {
    case 'success':
      return '已完成'
    case 'error':
      return '失败'
    case 'processing':
      return '转换中'
    default:
      return '待转换'
  }
}

/** 从原图地址解码并导出，给解码和编码合计最多 30 秒。 */
async function convertImage(file: UploadFile, options: typeof config, signal: AbortSignal) {
  const image = new Image()
  const canvas = document.createElement('canvas')
  let timer: ReturnType<typeof setTimeout> | undefined
  let stop: ((error: Error) => void) | undefined
  const deadline = new Promise<never>((_, reject) => {
    stop = reject
    timer = setTimeout(() => reject(new Error('图片转换超时，请重试或减小尺寸')), 30_000)
  })
  /** 撤销旧任务时停止等待，避免迟到的编码覆盖新结果。 */
  function abort() { stop?.(new Error('图片转换已取消')) }
  signal.addEventListener('abort', abort, { once: true })
  try {
    image.src = file.url
    await Promise.race([image.decode(), deadline]).catch(error => {
      throw error instanceof DOMException ? new Error('图片无法读取，文件可能损坏或浏览器不支持输入格式') : error
    })
    const nativeWidth = image.naturalWidth
    const nativeHeight = image.naturalHeight
    let width = options.width || nativeWidth
    let height = options.height || nativeHeight
    if (options.keepRatio && (options.width || options.height)) {
      const scale = Math.min(options.width ? options.width / nativeWidth : Infinity, options.height ? options.height / nativeHeight : Infinity)
      width = nativeWidth * scale
      height = nativeHeight * scale
    }
    width = Math.max(1, Math.round(width))
    height = Math.max(1, Math.round(height))
    if (!(nativeWidth > 0 && nativeHeight > 0 && Number.isSafeInteger(width * height))) throw new Error('图片尺寸无效，请检查输出尺寸')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法创建图片画布')
    if (!options.keepTransparency || options.outputFormat === 'jpg' || options.outputFormat === 'jpeg') {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, width, height)
    }
    ctx.drawImage(image, 0, 0, width, height)
    return await Promise.race([encodeImageCanvas(canvas, options.outputFormat, options.quality / 100), deadline])
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
    image.removeAttribute('src')
    canvas.width = 1
    canvas.height = 1
  }
}

/** 根据真实产物显示体积。 */
function getProcessedFileSize(uid: string) {
  const result = processedFiles.value.get(uid)
  return result ? formatFileSize(result.blob.size) : '-'
}

/** 格式、质量、尺寸或透明度变化时废弃旧结果，确保可用新参数再次转换。 */
watch(config, () => {
  activeConversion?.abort()
  if (processedFiles.value.size) conversionStatus.value = '参数已更新，请重新转换。'
  for (const result of processedFiles.value.values()) URL.revokeObjectURL(result.url)
  processedFiles.value.clear()
  for (const file of fileList.value) file.status = 'ready'
}, { flush: 'sync' })

onUnmounted(() => {
  disposed = true
  activeConversion?.abort()
  clearAll()
})

/** 校验本工具支持的扩展名、空文件和单文件大小。 */
const validateFile = (file: File): boolean => {
  // 检查文件大小
  if (!file.size || file.size > 20 * 1024 * 1024) {
    ElMessage.error('请选择 20 MB 以内的非空图片')
    return false
  }

  // 检查文件格式
  const format = file.name.split('.').pop()?.toLowerCase()
  if (!format || !supportedFormats.input.includes(format)) {
    ElMessage.error('不支持的文件格式')
    return false
  }

  return true
}

/** 优先预览真实的转换结果，待处理时仍显示原图。 */
const getPreviewUrl = (file: UploadFile): string => {
  if (file.status === 'success') {
    const processed = processedFiles.value.get(file.uid)
    return processed?.url || file.url
  }
  return file.url
}
</script>

<template>
  <div class="min-h-screen py-8 bg-gray-50">
    <div class="max-w-[1440px] mx-auto px-4">
      <!-- 标题区域 - 替换原来的 DetailHeader -->
      <div class="text-center mb-8">
        <h1 class="text-[32px] font-medium text-gray-900 mb-3">{{ $ensureFreeToolTitle(info.title) }}</h1>
        <p class="text-base text-gray-500">{{ info.subtitle }}</p>
      </div>

      <!-- 主要内容区域 - 添加新的卡片样式 -->
      <div class="image-format-primary-card bg-white rounded-xl p-8 mb-8 shadow-sm">
        <FileUploadZone
          title="选择或拖入图片"
          description="支持 JPG、PNG、WebP 等常见格式"
          hint="单张不超过 20 MB，每批最多 30 张"
          aria-label="选择要转换格式的图片"
          accept="image/*,.tiff,.tif" multiple :size="fileList.length ? 'compact' : 'default'"
          :disabled="isProcessing" @files="addFiles"
        />

        <!-- 转换设置 - 调整样式 -->
        <div v-if="fileList.length > 0" class="image-format-settings bg-gray-50 rounded-lg p-6 mt-6" data-smoke="image-format-settings">
          <div class="image-format-settings-header flex items-center justify-between mb-6">
            <div class="flex items-center space-x-2">
              <h3 class="text-sm font-medium text-gray-700">转换设置</h3>
              <span class="text-xs text-gray-400">设置输出参数</span>
            </div>
            <div class="flex items-center space-x-3">
              <el-button data-smoke="image-format-start" type="primary" @click="convertFormat" :loading="isProcessing" :disabled="isProcessing">
                开始转换
              </el-button>
              <el-button @click="clearAll" :disabled="isProcessing">
                清除全部
              </el-button>
            </div>
          </div>

          <!-- 设置选项 -->
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <!-- 格式选择 -->
            <div class="space-y-2">
              <label class="text-sm text-gray-600">输出格式</label>
              <el-select v-model="config.outputFormat" :disabled="isProcessing" class="w-full" data-smoke="image-format-output">
                <el-option v-for="format in supportedFormats.output"
                          :key="format"
                          :label="format.toUpperCase()"
                          :value="format" />
              </el-select>
            </div>

            <!-- 质量设置 -->
            <div class="space-y-2">
              <label class="text-sm text-gray-600">输出质量</label>
              <el-slider v-model="config.quality" :disabled="isProcessing" :min="1" :max="100" :step="1" show-input />
            </div>

            <!-- 尺寸设置 -->
            <div class="space-y-2">
              <label class="text-sm text-gray-600">输出尺寸</label>
              <div class="image-format-dimensions flex items-center gap-2">
                <el-input-number v-model="config.width" :disabled="isProcessing" :min="0" :step="1" placeholder="宽度" class="flex-1" />
                <span class="text-gray-400">×</span>
                <el-input-number v-model="config.height" :disabled="isProcessing" :min="0" :step="1" placeholder="高度" class="flex-1" />
                <el-checkbox v-model="config.keepRatio" :disabled="isProcessing">保持比例</el-checkbox>
              </div>
            </div>

            <!-- 其他选项 -->
            <div class="space-y-2">
              <label class="text-sm text-gray-600">其他选项</label>
              <div class="space-y-2">
                <el-checkbox v-model="config.keepTransparency" :disabled="isProcessing || config.outputFormat === 'jpg'">保持透明度</el-checkbox>
                <p v-if="config.outputFormat === 'jpg'" class="text-xs text-gray-500">JPG 的透明区域会填充白色。</p>
              </div>
            </div>
          </div>
        </div>

        <p v-if="conversionStatus" class="mt-3 text-sm text-gray-600" role="status">{{ conversionStatus }}</p>

        <!-- 文件列表 - 调整样式 -->
        <div v-if="fileList.length > 0" class="image-format-file-list bg-white rounded-lg p-6 border mt-6">
          <!-- 列表标题和批量下载 -->
          <div class="flex items-center justify-between mb-4">
            <h3 class="text-sm font-medium text-gray-700">文件列表</h3>
            <el-button type="primary"
                      data-smoke="image-format-download-all"
                      @click="downloadAllImages"
                      :disabled="isProcessing || !fileList.some(file => file.status === 'success')">
              全部下载
            </el-button>
          </div>

          <!-- 文件表格 -->
          <el-table data-smoke="image-format-files" :data="fileList" style="width: 100%">
            <el-table-column prop="name" label="文件名" />
            <el-table-column label="原始格式" width="100">
              <template #default="scope">
                {{ scope.row.name.split('.').pop()?.toUpperCase() }}
              </template>
            </el-table-column>
            <el-table-column label="转换格式" width="100">
              <template #default="scope">
                {{ processedFiles.get(scope.row.uid)?.format.toUpperCase() || '-' }}
              </template>
            </el-table-column>
            <el-table-column label="原始大小" width="120">
              <template #default="scope">
                {{ formatFileSize(scope.row.size) }}
              </template>
            </el-table-column>
            <el-table-column label="转换后大小" width="120">
              <template #default="scope">
                {{ getProcessedFileSize(scope.row.uid) }}
              </template>
            </el-table-column>
            <el-table-column prop="status" label="状态" width="100">
              <template #default="scope">
                <el-tag size="small" :type="getStatusType(scope.row.status)">
                  {{ getStatusText(scope.row.status) }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="预览" width="80">
              <template #default="scope">
                <el-image
                  :src="getPreviewUrl(scope.row)"
                  :preview-src-list="[getPreviewUrl(scope.row)]"
                  fit="cover"
                  class="w-8 h-8 rounded cursor-pointer"
                  :preview-teleported="true"
                />
              </template>
            </el-table-column>
            <el-table-column label="操作" width="124">
              <template #default="scope">
                <el-button link type="primary" size="small" @click="downloadFile(scope.row)"
                  :disabled="scope.row.status !== 'success'">
                  下载
                </el-button>
                <el-button link size="small" :disabled="isProcessing" @click="removeFile(scope.row)">移除</el-button>
              </template>
            </el-table-column>
          </el-table>
        </div>
      </div>

      <!-- 功能说明区域 -->
      <div class="bg-white rounded-xl p-8 mb-8 shadow-sm">
        <h2 class="text-xl font-medium text-gray-900 mb-6">功能特点</h2>
        <!-- 功能特点 -->
        <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div v-for="(feature, index) in features"
               :key="index"
               class="bg-white p-4 rounded-lg border border-gray-100">
            <div class="flex items-start space-x-3">
              <svg class="w-5 h-5 text-brand mt-0.5 flex-shrink-0"
                   fill="none"
                   stroke="currentColor"
                   viewBox="0 0 24 24">
                <path :d="feature.icon"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      stroke-width="2" />
              </svg>
              <div>
                <h3 class="font-medium text-gray-900 mb-1">{{ feature.title }}</h3>
                <p class="text-sm text-gray-500 leading-relaxed">{{ feature.desc }}</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 适用场景 -->
      <div class="bg-white rounded-xl p-8 mb-8 shadow-sm">
        <h2 class="text-xl font-medium text-gray-900 mb-6">适用场景</h2>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div v-for="(text, index) in usageScenarios"
               :key="index"
               class="flex items-start space-x-2">
            <svg class="w-4 h-4 text-green-500 mt-1 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
            </svg>
            <p class="text-sm text-gray-600">{{ text }}</p>
          </div>
        </div>
      </div>

      <!-- 常见问题 -->
      <div class="mt-8 bg-white rounded-lg p-6 border">
        <h2 class="text-xl font-medium text-gray-900 mb-6">常见问题解答</h2>
        <div class="space-y-6">
          <div v-for="(item, index) in faqs"
               :key="index"
               class="border-b border-gray-100 pb-6 last:border-0 last:pb-0">
            <h3 class="text-lg font-medium text-gray-800 mb-2">{{ item.question }}</h3>
            <p class="text-gray-600">{{ item.answer }}</p>
          </div>
        </div>
      </div>

      <!-- 工具推荐 -->
      <ToolsRecommend :currentPath="route.path" class="mt-8" />
    </div>
  </div>
</template>

<style scoped>
/* 窄屏仅收紧间距并允许设置控件换行，桌面保留原有布局。 */
@media (max-width: 639px) {
  .image-format-primary-card,
  .image-format-settings,
  .image-format-file-list {
    padding: 1rem;
    min-width: 0;
  }

  .image-format-settings-header {
    flex-wrap: wrap;
    gap: 1rem;
  }

  .image-format-settings-header > div {
    flex-shrink: 0;
  }

  .image-format-dimensions {
    flex-wrap: wrap;
  }

  .image-format-dimensions .el-input-number {
    flex: 1 1 calc(50% - 1rem);
    min-width: 0;
    width: 0;
  }

  .image-format-dimensions .el-checkbox {
    flex-basis: 100%;
  }

  .image-format-dimensions :deep(.el-input__wrapper) {
    padding-left: 25px;
    padding-right: 25px;
  }

  .image-format-dimensions :deep(.el-input-number__decrease),
  .image-format-dimensions :deep(.el-input-number__increase) {
    width: 24px;
  }
}

/* 上传组件样式 */
.upload-area {
  width: 100%;
  height: 100%;
}

.upload-area :deep(.el-upload) {
  width: 100%;
  height: 100%;
}

.upload-area :deep(.el-upload-dragger) {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  background: transparent;
}

/* 表格样式 */
:deep(.el-table) {
  --el-table-border-color: var(--el-border-color-lighter);
  --el-table-border: 1px solid var(--el-table-border-color);
  border-radius: 0.5rem;
  overflow: hidden;
}

:deep(.el-table th.el-table__cell) {
  background-color: var(--el-fill-color-light);
}

/* 预览图片样式 */
:deep(.el-image) {
  border-radius: 4px;
  overflow: hidden;
}
</style>
