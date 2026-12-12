<!--
 * @file ImgWatermark.vue
 * @description 图片批量水印工具组件，支持自定义文字、图片水印
 * @author UIED技术团队
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @createDate 2024-12-22
 *
 * 功能特性：
 * 1. 支持拖拽和点击批量上传图片
 * 2. 支持文字水印和图片水印
 * 3. 支持自定义水印位置、透明度、大小
 * 4. 支持JPG、PNG、WebP等主流格式
 * 5. 本地处理，保护图片隐私
 * 6. 支持批量下载处理后的图片
-->

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { ref, watch, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'
import FileUploadZone from '@/components/Common/FileUploadZone.vue'
import ToolsRecommend from '@/components/Common/ToolsRecommend.vue'
import { createConvertedImageNames, encodeImageCanvas } from '@/utils/imageFormatConversion'
import { buildMediaArchive, downloadMediaBlob } from '@/utils/mediaArchive'

const route = useRoute()

// 组件配置信息
const info = {
  title: "免费批量添加图片水印",
  subtitle: "专业的在线图片水印工具，支持批量添加文字或图片水印"
}

// 状态管理
const fileList = ref<File[]>([])
const watermarkText = ref('') // 水印文字
const watermarkImage = ref<File | null>(null) // 水印图片
const watermarkPosition = ref('bottomRight') // 水印位置
const watermarkOpacity = ref(0.5) // 水印透明度
const watermarkSize = ref(30) // 水印大小
const processedImages = ref<{ name: string; blob: Blob; url: string }[]>([])
const resultMessage = ref('')
let disposed = false
let revision = 0
const isProcessing = ref(false) // 处理状态
const watermarkType = ref('text') // 水印类型：text/image
const watermarkDensity = ref(1.5) // 水印密度，默认1.5
const watermarkImagePreview = ref('')

// 水印位置选项
const positionOptions = [
  { label: '左上角', value: 'topLeft' },
  { label: '右上角', value: 'topRight' },
  { label: '左下角', value: 'bottomLeft' },
  { label: '右下角', value: 'bottomRight' },
  { label: '居中', value: 'center' },
  { label: '全局铺满', value: 'tile' }
]

// 功能特点
const features = [
  {
    title: '批量处理',
    desc: '支持多张图片同时添加水印，提高工作效率'
  },
  {
    title: '多样水印',
    desc: '支持文字水印和图片水印，满足不同场景需求'
  },
  {
    title: '自定义设置',
    desc: '可调节水印位置、透明度、大小等参数'
  }
]

// 适用场景
const usageScenarios = [
  '摄影作品：为照片添加版权保护',
  '电商运营：为商品图片添加品牌标识',
  '设计创作：为设计作品添加作者签名',
  '营销推广：为宣传图片添加品牌logo'
]

// 常见问题
const faqs = [
  {
    question: '支持哪些图片格式？',
    answer: '支持JPG、PNG、WebP等主流图片格式，单个文件大小不超过20MB。'
  },
  {
    question: '水印会影响原图质量吗？',
    answer: '不会。我们采用高质量的图片处理技术，确保添加水印后图片质量不会明显降低。'
  },
  {
    question: '有批量处理数量限制吗？',
    answer: '为了确保处理效率，建议单次上传不超过50张图片。如需处理更多图片，可分批进行。'
  },
  {
    question: '如何选择合适的水印设置？',
    answer: '建议根据图片用途选择：版权保护选择半透明文字水印，品牌推广选择logo图片水印，注意调整大小和位置以不影响主体内容。'
  }
]

const MAX_FILES = 50
const MAX_IMAGE_BYTES = 20 * 1024 * 1024

/** 合并选择和拖放入口，对图片格式、字节数与批次容量使用同一套校验。 */
function addFiles(incoming: File[]) {
  if (isProcessing.value) return
  const accepted: File[] = []
  for (const file of incoming) {
    if (!file.type.startsWith('image/') || !file.size || file.size > MAX_IMAGE_BYTES) {
      ElMessage.warning(`无法加入「${file.name}」，请选择 20 MB 以内的有效图片`)
      continue
    }
    if (fileList.value.length + accepted.length >= MAX_FILES) {
      ElMessage.warning(`单批最多支持 ${MAX_FILES} 张图片`)
      break
    }
    accepted.push(file)
  }
  if (accepted.length) fileList.value = [...fileList.value, ...accepted]
}

/** 从本地文件解码图片，失败或长时间无法读取时结束当前文件。 */
async function decodeLocalImage(file: File) {
  const image = new Image()
  const url = URL.createObjectURL(file)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    image.src = url
    await Promise.race([
      image.decode(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('图片读取超时')), 30_000)
      })
    ])
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('图片尺寸无效')
    return image
  } finally {
    clearTimeout(timer)
    URL.revokeObjectURL(url)
  }
}

/** 捕获本批次配置和水印文件，确保所有图片使用相同的设置。 */
function snapshotSettings() {
  return {
    text: watermarkText.value.trim(),
    position: watermarkPosition.value,
    opacity: watermarkOpacity.value,
    size: watermarkSize.value,
    density: watermarkDensity.value
  }
}

/** 将文本或已解码的图片水印绘到原图上，返回经过文件头校验的 PNG。 */
async function addWatermark(image: HTMLImageElement, settings: ReturnType<typeof snapshotSettings>, logo?: HTMLImageElement) {
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  try {
    if (canvas.width * canvas.height > 32_000_000) throw new Error('图片像素过大')
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法创建图片画布')
    ctx.drawImage(image, 0, 0)
    ctx.fillStyle = '#000'
    ctx.font = `${settings.size}px Arial`
    ctx.textBaseline = 'top'
    ctx.globalAlpha = settings.opacity
    const ratio = logo ? settings.size / Math.max(logo.naturalWidth, logo.naturalHeight) : 1
    const width = logo ? logo.naturalWidth * ratio : ctx.measureText(settings.text).width
    const height = logo ? logo.naturalHeight * ratio : settings.size
    /** 在已计算的位置绘制一次，文字和图标共用同一布局。 */
    const draw = (x: number, y: number) => {
      if (logo) ctx.drawImage(logo, x, y, width, height)
      else ctx.fillText(settings.text, x, y)
    }
    if (settings.position === 'tile') {
      const minSpacing = Math.sqrt(canvas.width * canvas.height / 3000)
      const spacing = Math.max(Math.max(width, height) * settings.density, minSpacing)
      for (let y = -spacing / 2; y < canvas.height; y += spacing) {
        for (let x = -spacing / 2; x < canvas.width + spacing; x += spacing) {
          ctx.save()
          ctx.translate(x, y)
          ctx.rotate(Math.PI / 4)
          draw(0, 0)
          ctx.restore()
        }
      }
    } else {
      const padding = Math.min(20, Math.max(0, (canvas.width - width) / 2), Math.max(0, (canvas.height - height) / 2))
      const right = Math.max(0, canvas.width - width - padding)
      const bottom = Math.max(0, canvas.height - height - padding)
      const positions: Record<string, [number, number]> = {
        topLeft: [padding, padding], topRight: [right, padding],
        bottomLeft: [padding, bottom], bottomRight: [right, bottom],
        center: [Math.max(0, (canvas.width - width) / 2), Math.max(0, (canvas.height - height) / 2)]
      }
      draw(...positions[settings.position])
    }
    return await encodeImageCanvas(canvas, 'png', 1)
  } finally {
    canvas.width = 1
    canvas.height = 1
  }
}

/** 释放旧结果的预览地址，防止配置更改后仍可下载上一批产物。 */
function clearResults() {
  for (const image of processedImages.value) URL.revokeObjectURL(image.url)
  processedImages.value = []
}
watch([fileList, watermarkType, watermarkText, watermarkImage, watermarkPosition, watermarkOpacity, watermarkSize, watermarkDensity], () => {
  revision++
  if (processedImages.value.length) resultMessage.value = '设置或图片已更改，请重新添加水印。'
  clearResults()
})

/** 逐张处理批次，坏图单独报错，其余图片继续生成。 */
async function processImages() {
  if (isProcessing.value || !fileList.value.length || disposed) return
  const settings = snapshotSettings()
  const logoFile = watermarkType.value === 'image' ? watermarkImage.value : null
  if (watermarkType.value === 'image' && !logoFile) {
    ElMessage.warning('请先选择水印图片')
    return
  }
  if (watermarkType.value === 'text' && !settings.text) {
    ElMessage.warning('请输入水印文字')
    return
  }

  const batch = [...fileList.value]
  const current = revision
  const filenames = createConvertedImageNames(batch.map(file => ({ name: `watermarked_${file.name}`, format: 'png' })))
  const failed: string[] = []
  clearResults()
  resultMessage.value = ''
  isProcessing.value = true
  try {
    const logo = logoFile ? await decodeLocalImage(logoFile) : undefined
    for (const [index, file] of batch.entries()) {
      if (disposed || revision !== current) return
      try {
        const source = await decodeLocalImage(file)
        if (disposed || revision !== current) return
        const blob = await addWatermark(source, settings, logo)
        if (disposed || revision !== current) return
        processedImages.value.push({ blob, name: filenames[index], url: URL.createObjectURL(blob) })
      } catch (error) {
        failed.push(`${file.name}（${error instanceof Error && error.message === '图片像素过大' ? '图片像素过大' : '无法解码或生成 PNG'}）`)
      }
    }
    if (disposed || revision !== current) return
    if (failed.length) {
      resultMessage.value = `成功 ${processedImages.value.length} 张。无法处理：${failed.join('、')}`
    } else {
      resultMessage.value = `已处理 ${processedImages.value.length} 张图片。`
    }
  } catch {
    if (!disposed) resultMessage.value = '水印图片无法读取，请换一张后重试。'
  } finally {
    isProcessing.value = false
  }
}

/** 直接打包成功的 PNG，离开页面后忽略迟到的压缩包。 */
async function downloadImages() {
  if (isProcessing.value || !processedImages.value.length || disposed) return
  const current = revision
  isProcessing.value = true
  try {
    const archive = await buildMediaArchive(processedImages.value, 'watermarked_images')
    if (!disposed && revision === current) downloadMediaBlob(archive, 'watermarked_images.zip')
  } catch {
    if (!disposed) ElMessage.error('图片打包下载失败，请重试')
  } finally {
    isProcessing.value = false
  }
}

/** 清除原图队列和旧结果提示。 */
function clearImages() {
  if (isProcessing.value) return
  fileList.value = []
  clearResults()
  resultMessage.value = ''
}

/** 移除一张原图，所有结果会按当前输入重新计算。 */
function removeFile(index: number) {
  if (!isProcessing.value) fileList.value = fileList.value.filter((_, position) => position !== index)
}

/** 替换水印图及其预览，回收前一次使用的对象地址。 */
function setWatermarkImage(file: File | null) {
  if (isProcessing.value) return
  if (file && (!file.type.startsWith('image/') || !file.size || file.size > MAX_IMAGE_BYTES)) {
    ElMessage.warning('请选择 20 MB 以内的水印图片')
    return
  }
  if (watermarkImagePreview.value) URL.revokeObjectURL(watermarkImagePreview.value)
  watermarkImage.value = file
  watermarkImagePreview.value = file ? URL.createObjectURL(file) : ''
}

onUnmounted(() => {
  disposed = true
  clearResults()
  if (watermarkImagePreview.value) URL.revokeObjectURL(watermarkImagePreview.value)
})
</script>

<template>
  <div class="min-h-screen">
    <div class="mx-auto">
      <!-- 标题区域 -->
      <div class="bg-white rounded-xl p-8 mb-4 shadow-sm">
        <div class="text-center mb-8 relative">
          <h1 class="text-4xl font-bold mb-3 relative inline-flex flex-col items-center">
            <div class="relative px-12">
              <span class="text-gray-800 hover:text-gray-600 transition-colors duration-300">{{ $ensureFreeToolTitle(info.title) }}</span>
            </div>
          </h1>
          <p class="text-gray-500 text-sm mt-6">{{ info.subtitle }}</p>
        </div>

        <!-- 上传区域 -->
        <div class="grid grid-cols-1 gap-8">
          <div class="bg-white border border-gray-200 rounded-lg p-6">
            <FileUploadZone
              title="选择或拖入图片"
              description="支持 JPG、PNG、WebP 等常见格式"
              hint="单张不超过 20 MB，每批最多 50 张"
              aria-label="选择要添加水印的图片"
              accept="image/*" multiple :disabled="isProcessing"
              @files="addFiles"
            />
            <ul v-if="fileList.length" class="mt-4 max-h-44 overflow-y-auto divide-y divide-gray-100">
              <li v-for="(file, index) in fileList" :key="index" class="flex items-center justify-between gap-3 py-2">
                <span class="min-w-0 break-all text-sm">{{ file.name }}</span>
                <button type="button" class="shrink-0 px-3 py-2 text-sm text-gray-600" :disabled="isProcessing"
                  :aria-label="`移除 ${file.name}`" @click="removeFile(index)">移除</button>
              </li>
            </ul>
          </div>

          <!-- 水印设置区域 -->
          <div class="bg-white border border-gray-200 rounded-lg p-6">
            <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h3 class="text-base font-medium text-gray-700">水印设置</h3>
              <div class="flex flex-wrap items-center gap-y-2">
                <el-button type="primary" @click="processImages" :loading="isProcessing"
                  :disabled="fileList.length === 0">
                  添加水印
                </el-button>
                <el-button @click="downloadImages" :disabled="processedImages.length === 0 || isProcessing">
                  打包下载
                </el-button>
                <el-button @click="clearImages" :disabled="isProcessing">
                  清除图片
                </el-button>
              </div>
            </div>

            <fieldset class="space-y-6 min-w-0" :disabled="isProcessing">
              <!-- 水印类型选择 -->
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label class="block text-sm font-medium text-gray-700 mb-2">水印类型</label>
                  <el-radio-group v-model="watermarkType" class="flex space-x-4">
                    <el-radio :value="'text'">文字水印</el-radio>
                    <el-radio :value="'image'">图片水印</el-radio>
                  </el-radio-group>
                </div>
              </div>

              <!-- 水印内容设置 -->
              <div v-if="watermarkType === 'text'" class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label class="block text-sm font-medium text-gray-700 mb-2">水印文字</label>
                  <el-input v-model="watermarkText" placeholder="请输入水印文字" />
                </div>
                <div>
                  <label class="block text-sm font-medium text-gray-700 mb-2">文字大小</label>
                  <el-slider v-model="watermarkSize" :min="12" :max="72" />
                </div>
              </div>
              <div v-else class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label class="block text-sm font-medium text-gray-700 mb-2">水印图片</label>
                  <div class="space-y-2">
                    <FileUploadZone title="选择水印图片" size="compact" accept="image/*" :disabled="isProcessing"
                      @files="setWatermarkImage($event[0])" />
                    <div v-if="watermarkImagePreview" class="flex items-center gap-3">
                      <img :src="watermarkImagePreview" alt="水印预览" class="h-16 w-16 object-contain" />
                      <button type="button" class="px-3 py-2 text-sm text-gray-600" @click="setWatermarkImage(null)">移除水印</button>
                    </div>
                  </div>
                </div>
                <div>
                  <label class="block text-sm font-medium text-gray-700 mb-2">水印大小</label>
                  <el-slider v-model="watermarkSize" :min="30" :max="300" />
                </div>
              </div>

              <!-- 通用设置 -->
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label class="block text-sm font-medium text-gray-700 mb-2">水印位置</label>
                  <el-select v-model="watermarkPosition" class="w-full">
                    <el-option v-for="option in positionOptions" :key="option.value" :label="option.label"
                      :value="option.value" />
                  </el-select>
                </div>
                <div>
                  <label class="block text-sm font-medium text-gray-700 mb-2">透明度</label>
                  <el-slider v-model="watermarkOpacity" :min="0.1" :max="1" :step="0.1" />
                </div>
              </div>

              <!-- 密度控制 -->
              <div v-if="watermarkPosition === 'tile'" class="grid grid-cols-2 gap-4">
                <div>
                  <label class="block text-sm font-medium text-gray-700 mb-2">水印密度</label>
                  <el-slider v-model="watermarkDensity" :min="0.5" :max="3" :step="0.1" :marks="{
                    0.5: '密集',
                    1.5: '适中',
                    3: '稀疏'
                  }" />
                </div>
              </div>
            </fieldset>
            <p v-if="resultMessage" class="mt-4 text-sm text-gray-700" role="status">{{ resultMessage }}</p>
          </div>

          <!-- 预览区域 -->
          <div v-if="processedImages.length > 0" class="bg-white border border-gray-200 rounded-lg p-6">
            <h4 class="text-base font-medium text-gray-700 mb-4">处理结果预览</h4>
            <div class="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
              <div v-for="(img, index) in processedImages" :key="index" class="relative aspect-square">
                <img :src="img.url" :alt="img.name" class="w-full h-full object-contain rounded-lg" loading="lazy" />
              </div>
            </div>
          </div>

          <!-- 功能说明区域 -->
          <div class="bg-white border border-gray-200 rounded-lg p-6">
            <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div v-for="(feature, index) in features" :key="index" class="flex items-center gap-3">
                <div class="w-10 h-10 rounded-lg bg-blue-50 flex items-center justify-center">
                  <svg class="w-5 h-5 text-blue-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M5 13l4 4L19 7" />
                  </svg>
                </div>
                <div>
                  <h3 class="text-base font-medium text-gray-900">{{ feature.title }}</h3>
                  <p class="text-sm text-gray-600 mt-1">{{ feature.desc }}</p>
                </div>
              </div>
            </div>

            <!-- 适用场景说明 -->
            <div class="mt-8">
              <h2 class="text-lg font-medium text-gray-900 mb-4">适用场景</h2>
              <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div v-for="(text, index) in usageScenarios" :key="index" class="flex items-center gap-3">
                  <div class="w-2 h-2 rounded-full bg-blue-500"></div>
                  <p class="text-sm text-gray-600">{{ text }}</p>
                </div>
              </div>
            </div>

            <!-- 常见问题解答 -->
            <div class="mt-8">
              <h2 class="text-xl font-semibold text-gray-900 mb-6">常见问题</h2>
              <div class="space-y-6">
                <div v-for="(item, index) in faqs" :key="index"
                  class="pb-6 border-b border-gray-200 last:pb-0 last:border-0">
                  <h3 class="text-base font-medium text-gray-900 mb-3">{{ item.question }}</h3>
                  <p class="text-sm text-gray-600 leading-relaxed">{{ item.answer }}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 工具推荐 -->
      <ToolsRecommend :currentPath="route.path" />
    </div>
  </div>
</template>

<style scoped>
/* 预览图片样式 */
img {
  max-width: 100%;
  height: auto;
  display: block;
  user-select: none;
  -webkit-user-drag: none;
}
</style>
