# 3.0.7 修复记录与可执行回归

核对基线为根仓本地 `78a56454`。这份清单回答两个问题。一是哪些历史修复已有可重复的检查，二是检查还会漏掉什么。提交的粒度不同，一个提交中可能同时出现文件错乱、交互和后台保存等多个问题。

## 范围与读法

基线 `78a56454` 可达 239 个提交，检查了其中 235 个非合并提交的标题和正文。按修复、回归、异常、失效等关键词初筛得 70 个，扩展到丢失、越权、防双扣等词后增加了 `0733eb95`。完整表达式在 `scripts/audit-regression-properties.mjs`。另对照了 3.0.4、3.0.6、3.0.7 三份 bug-audit、2026-10-18 的文本文件排查和视频预扣回归记录。没有接入线上工单、私有历史仓或其他分支。

从基线到 `eb015a28` 新增 5 个命中筛选条件的修复提交，列在表格最前面。合计 76 个候选，其中 72 个有对应行为的属性验证，4 个为资料或仓库维护。后续核对以脚本读取的当前分支为准。

- **属性**表示有生成或枚举输入、对照模型、整份目录或完整路由集合上的断言。结论限于该行描述的行为。
- **部分**表示至少一个行为有属性验证，同一提交还包含独立的场景或人工边界。
- **场景**表示目前只有固定样例、浏览器流程或构建检查。
- **资料**表示仓库维护、文案或资料，保留追溯入口。此类记录没有计作产品行为测试。

运行 `node scripts/audit-regression-properties.mjs` 校验当前历史中每个候选哈希都出现一次、证据文件存在。新增候选未登记、重复登记、证据缺失、历史不完整都会失败。`--strict` 还会在有“部分”或“场景”时返回非零。运行各项测试和核对断言语义仍是独立步骤。下表路径均相对于仓库根目录。

| 提交 | 状态 | 可验证行为与边界 | 主要证据 |
| --- | --- | --- | --- |
| eb015a28 | 属性 | 先校验整组增量文件，清单外 SQL 不执行。两版临时 MySQL 验证菜单、目录及渠道配置保留，模型编号仅在目标渠道完整匹配时转换 | scripts/release/deploy-update.test.mjs scripts/release/package-fullstack.test.mjs scripts/check-patch-properties.mjs scripts/dev/fullstack.property.test.mjs backend/likeadmin-go/server/admin/service/setting/ai_model_test.go backend/likeadmin-go/server/admin/routers/common/proxy_property_test.go |
| 6589242e | 属性 | 同名文件按输入顺序分配名称，四种页面旋转下页码保持可见，混入坏文件时核对有效页数、顺序、尺寸和像素 | src/utils/conversion.property.spec.ts src/utils/media.property.spec.ts src/components/Tools/PdfPageNumber/index.spec.ts scripts/check-pdf-batches.mjs scripts/smoke-file-workflows.mjs |
| 69e45e8e | 属性 | 后台只确认已送出的编辑快照，验证网站配置字段组合、列表扩展值和批量写入任一位置失败时的事务回滚 | backend/likeadmin-go/admin/scripts/admin-config-safety.test.mjs backend/likeadmin-go/admin/scripts/sidebar-config-flow.test.mjs backend/likeadmin-go/server/admin/service/setting/website_sidebar_save_test.go backend/likeadmin-go/server/admin/service/setting/website_patch_save_test.go backend/likeadmin-go/server/admin/service/channel/channel_test.go |
| 2ef308f4 | 属性 | 目录索引与顺序查找一致，主站、后台和同步脚本的入口键相同。验证榜单分值守恒、重复点击只校验一次、预扣和终态交错时至多结算一次 | src/services/toolCatalog.property.spec.ts src/services/toolIdentity.property.spec.ts src/composables/useToolConsume.spec.ts src/components/Tools/Video/VideoCompress/billing.property.spec.ts backend/likeadmin-go/server/admin/service/common/runtime_property_test.go scripts/check-catalog-properties.mjs |
| ce55c55e | 属性 | 多地址配置和默认对象互相隔离，异常业务码不写入登录态，支付最多导航一次，换图后忽略迟到结果。支付测试使用替身 | src/services/siteConfig.property.spec.ts src/services/apiCode.property.spec.ts src/services/paymentNavigation.property.spec.ts src/components/Tools/AI/AIMattingHub.property.spec.ts scripts/check-navigation-properties.mjs |
| 78a56454 | 属性 | 横纵图片顺序与页尺寸、版本子序列及扩展字段、保存中编辑、版本组合、GIF 十档画质。两路文案源 144 种组合与前端十类文案和翻译回退 | src/components/Tools/ImageToPdf/buildImagePdf.spec.ts backend/likeadmin-go/server/admin/service/defaults/tools_changelog_property_test.go scripts/release/package-fullstack.test.mjs backend/likeadmin-go/admin/scripts/arco-table-columns.test.mjs src/components/Tools/ImageToGif/ImageToGif.spec.ts backend/likeadmin-go/admin/scripts/admin-config-safety.test.mjs backend/likeadmin-go/server/admin/service/common/runtime_property_test.go src/services/apiCode.property.spec.ts |
| 8e8fb7d4 | 属性 | 五个快讯源的失败与空态组合、跨北京时间零点的倒数、壁纸协议与业务码、两条抠图渠道的图片头、换图与迟到回调 | src/services/rss-news.spec.ts src/utils/conversion.property.spec.ts src/services/wallpaper.property.spec.ts src/services/matting.spec.ts src/components/Tools/AI/AIMattingHub.property.spec.ts |
| b6a747f4 | 属性 | 同文件重试不重复预扣，换账号、换文件、结束或授权迟到时核对结算轨迹。只建模客户端产生请求的次数 | src/components/Tools/Video/VideoCompress/billing.property.spec.ts scripts/prove-invariants.py |
| 34ee5261 | 属性 | GIF 合帧与抽帧保时长，图片归档名去重。16 种真实 PDF 组合经 WASM 压缩后由独立阅读器核验页序、文字、表单、链接、旋转与裁剪框 | src/utils/media.property.spec.ts src/utils/conversion.property.spec.ts src/components/Tools/PdfCompress/pdfCompressionCore.spec.ts scripts/smoke-image-compression.mjs src/components/Tools/ImageCompress/ImageCompress.spec.ts |
| a163f4af | 属性 | 视频交付阈值、处理重试和结算状态。12 份浏览器实录结果解码核对首尾标记、时长、声音与重试次数。服务端 H.264 转码另有 AVI 实测 | backend/likeadmin-go/server/admin/service/common/runtime_property_test.go src/components/Tools/Video/VideoCompress/billing.property.spec.ts scripts/smoke-video-compression.mjs scripts/check-video-properties.mjs |
| 9979bb63 79b5b7c5 b2c6b54c | 属性 | 同步种子不覆盖已有策略，异步编辑、快照确认、同名定位和零值保留。网站 55 个字段两两组合仅更新指定键，54 次故障回滚，21 个列表保留扩展值、拒绝畸形输入 | backend/likeadmin-go/admin/scripts/admin-config-safety.test.mjs backend/likeadmin-go/admin/scripts/tool-catalog-editor.test.mjs backend/likeadmin-go/admin/scripts/config-editor-lifecycle.test.mjs backend/likeadmin-go/server/admin/service/setting/website_sidebar_save_test.go backend/likeadmin-go/server/admin/service/setting/website_patch_save_test.go |
| cee394d7 | 属性 | 分页请求的成败和乱序、末页删除后有界补查。576 种链接组合验证预览标记仅限同源且不重复，参数、锚点和子路径保持一致 | backend/likeadmin-go/admin/scripts/use-paging.test.mjs backend/likeadmin-go/admin/scripts/tools-preview-url.test.mjs |
| 38b5a0e1 | 资料 | 根仓管理边界与 Git 元数据备份约定 | docs/git-workspace-management.md |
| f54975d8 | 属性 | JSON 数字与嵌套单元格、附件名往返、同名 PDF 乱序提取、不同 DPI 和旋转角下的实际像素、切图和榜单并发重试 | src/utils/conversion.property.spec.ts src/utils/media.property.spec.ts src/components/Tools/PdfExtractText/index.spec.ts src/components/Tools/PdfToImages/index.spec.ts src/components/Tools/ImgCut/ImgCut.spec.ts scripts/check-pdf-batches.mjs src/services/toolRanking.spec.ts |
| 47e2e3e3 6f01e945 | 属性 | 预渲染的标题、描述、规范地址、社交地址、索引许可和正文同时成立，全部收录路径都能挂载或正确跳转 | scripts/build/prerender-tools.test.mjs scripts/check-built-routes.mjs src/services/siteSeo.spec.ts |
| e5b669ac | 属性 | 地址与超时策略不同的请求不串用，同键并发合并，严格配置拒绝无效业务码和开关，默认配置无共享子对象 | src/services/siteConfig.property.spec.ts src/services/siteConfig.spec.ts |
| 5abacab8 | 属性 | 交叉检查 25 种前后台版本组合，两个相同短前缀提交与三段字节交叉写入，发布信息和清单必须指向相同提交和最终内容 | scripts/release/package-fullstack.test.mjs |
| 94562743 | 属性 | 三类表格加载乱序及迟到错误。三张图的六种完成顺序与八种成败组合，预览和导出只绘制成功图片各一次，位置和尺寸相同 | src/components/Tools/CsvToExcel/spreadsheetRead.spec.ts src/components/Tools/ImageJoiner/ImageJoiner.spec.ts |
| a76ad8d1 | 属性 | WAV 逐样本偏移和交错、免费值与保存门禁、快讯源聚合，Logo 和资讯各 48 组乱序成败组合只发布最新结果 | src/utils/media.property.spec.ts backend/likeadmin-go/admin/scripts/admin-config-safety.test.mjs src/components/Tools/Design/LogoSpec.spec.ts src/services/rss-news.spec.ts src/components/Tools/AI/AINews.spec.ts backend/likeadmin-go/admin/scripts/tool-catalog-editor.test.mjs |
| 31e0ccc0 | 属性 | 后台主题明暗切换与 RGB 边界值不覆盖状态色。主站两种配色偏好、四种屏宽、两种浏览器下，Element Plus 主色与悬停色跟随品牌令牌，成功和危险色保持独立 | backend/likeadmin-go/admin/scripts/admin-theme.test.mjs scripts/check-layout-properties.mjs |
| a9ec0b76 | 属性 | 仅迁移“每日文章”的历史根地址，保留其他标题、子路径、顺序和未知字段，重复迁移幂等 | backend/likeadmin-go/server/admin/service/defaults/tools_sidebar_recommend_test.go |
| 7b0722c1 | 属性 | JSON 词法保真、归档编号和重复扩展名、ICO 目录及内嵌 PNG 对应全部尺寸子集 | src/utils/conversion.property.spec.ts src/utils/faviconExport.spec.ts scripts/smoke-image-format.mjs |
| 9b4c11e0 9c491009 | 属性 | 跨进制、闰年、Unicode、SQL 字面量和 PDF 范围及旋转。核验三页全部 6 种排列、36 对区间的提取及拆分、单段和逐页拆分的内容流与方向 | src/utils/conversion.property.spec.ts src/utils/media.property.spec.ts scripts/release/lib/vue-router-paths.test.mjs scripts/smoke-pdf-page-editing.mjs scripts/check-pdf-batches.mjs src/components/Tools/PdfCompress/pdfCompressionCore.spec.ts |
| 69878ed9 | 属性 | 榜单读写乱序与工具、事件计数窗口，视频能力和业务码。文本与图片代理核对两种类型、五种状态的响应头与正文，登录、学习和压缩拒绝错误码。上游仅用本地替身 | src/components/Common/ToolRankingBoard.spec.ts src/services/videoCompress.spec.ts backend/likeadmin-go/server/admin/service/common/runtime_property_test.go src/services/homepageLearning.spec.ts src/services/apiCode.property.spec.ts src/services/toolRanking.spec.ts backend/likeadmin-go/server/admin/routers/common/proxy_property_test.go |
| a381ee11 | 属性 | CRF 的 0 至 51、异常值和默认值，服务端快速和均衡参数维持画质 | src/services/videoCompress.spec.ts backend/likeadmin-go/server/admin/service/common/video_compress_test.go |
| 25755ef9 | 属性 | 重复站点词经一次清洗后，再清洗不再变化 | src/services/siteConfig.property.spec.ts |
| f1f1cb6a | 属性 | 全部静态路由的裸路径与尾斜杠规则一致，根路径只有一个规则 | scripts/release/lib/vue-router-paths.test.mjs |
| d2dc8669 b11cec48 | 属性 | 搜索结果与图片输入边界，Nginx 逐条请求登记入口、错误路径和构建资源，校验状态、正文、查询、禁止索引和缓存头。线上 CDN 仍需单独核对 | src/services/toolCatalog.property.spec.ts scripts/release/lib/vue-router-paths.test.mjs scripts/smoke-search-navigation.mjs scripts/check-static-http.mjs src/constants/imageCompress.spec.ts scripts/check-catalog-properties.mjs |
| ef2cd6d6 25d2199f | 属性 | 包括关于页和更新记录在内的打包路由脚本均能加载、挂载，无未捕获的引用异常 | scripts/check-built-routes.mjs scripts/check-layout-properties.mjs |
| 26325a98 342c7999 3ca03229 | 属性 | 三个榜单周期全部完成与失败顺序只发布最新结果，失败可重试，旧请求不解除新请求的等待 | src/components/Common/ToolRankingBoard.spec.ts src/services/toolRanking.spec.ts |
| 31e37438 | 属性 | 遍历支持的 MIME 类型，提交大小上限前后一字节和上限本身，检验文案、队列容量、超量拒绝与移除后补位 | src/constants/imageCompress.spec.ts src/components/Tools/ImageCompress/ImageCompress.spec.ts scripts/smoke-image-compression.mjs |
| 12229888 | 属性 | 1、3、8、9 个等分候选的截断、鼠标点击、回车和上下键回绕，结果必须在当前窗口打开并关闭浮层 | src/services/toolCatalog.property.spec.ts scripts/smoke-search-navigation.mjs scripts/check-catalog-properties.mjs |
| a072ac04 | 属性 | 目录和正文按版本一一对应，碰撞与筛选后锚点稳定，多宽度无水平溢出 | src/components/Home/changelogAnchors.property.spec.ts scripts/check-layout-properties.mjs |
| 1a374ca1 | 属性 | 默认版本的不同子集、重复项、倒序、自定义字段与再次清洗保持稳定 | backend/likeadmin-go/server/admin/service/defaults/tools_changelog_property_test.go |
| 8eb653a6 | 属性 | 更新记录稳定，Go 在目标渠道按完整编号兼容 8 个旧模型。真实配置接口、可选列表与代理请求一致，原始值不变。现行增量清单重复验证，退役 SQL 的误改可用 --models-only 复现 | backend/likeadmin-go/server/admin/service/setting/ai_model_test.go scripts/check-patch-properties.mjs backend/likeadmin-go/server/admin/service/defaults/tools_changelog_property_test.go backend/likeadmin-go/server/admin/routers/common/proxy_property_test.go scripts/release/package-fullstack.test.mjs scripts/release/deploy-update.test.mjs |
| 06d53e63 | 资料 | 历史 Gitee 文档地址修订，当前基线按项目规则识别 | docs/git-workspace-management.md |
| 4e06dc86 | 属性 | 工作台分栏、标题和横向边界按屏宽核验。两个必需补丁在清单中，每个前缀在空目录连续复制两次后文件名和内容一致 | backend/likeadmin-go/admin/scripts/smoke-workbench.mjs scripts/release/package-fullstack.test.mjs |
| b8c6fa8e ca0546ec 26a5a43f 97e09dce | 属性 | 配置异常、停用、关闭登录、免费、校验和收费模式按组合验证放行与调用次数 | src/composables/useToolConsume.spec.ts src/services/siteConfig.property.spec.ts scripts/audit-tool-runtime-gate.mjs |
| 7b2d5ac4 67b18f84 | 属性 | 现行兼容补丁在 MySQL 5.6 与 8.0 各 32 种初始状态下重复执行三次，父子菜单、角色授权和业务字段保持一致 | scripts/check-patch-properties.mjs |
| 9811976f | 属性 | 增量清单任意前缀重复生成时摘要和文件一致。拒绝初始化脚本、退役补丁、错误顺序、内容不符和缺项，校验失败不访问数据库。品牌旧值、缺失和其他分组隔离 | scripts/check-patch-properties.mjs scripts/release/package-fullstack.test.mjs scripts/dev/fullstack.property.test.mjs scripts/release/deploy-update.test.mjs |
| 54039fcb | 属性 | 枚举角色权限集合、跨闰年最近十五日窗口和多字节消息拆分，保留只读边界与总字节上限 | backend/likeadmin-go/server/middleware/auth_test.go backend/likeadmin-go/server/admin/service/common/runtime_property_test.go backend/likeadmin-go/server/admin/service/setting/ai_model_test.go |
| 0ee4fed6 0ba54861 23fb5a2e | 属性 | 内置路由键跨端一致，官网菜单改名只影响指定权限。37 组目录配置按最新记录决定是否补缺，32 种侧栏组合保留已有值。问号链接和表情不能触发全表覆盖 | src/services/toolIdentity.property.spec.ts scripts/check-patch-properties.mjs scripts/dev/fullstack.property.test.mjs |
| 0e8f2885 | 属性 | Chrome 和 Firefox 中，四种屏宽、两种系统配色偏好下，根字号不被缩小，工具箱每张卡片的标题至少 15 px 且在卡片内部，375 px 视口下卡片宽度至少 280 px | scripts/check-layout-properties.mjs src/components/Layout/Header/Header.spec.ts |
| 788d2ec8 | 属性 | 抠图健康检查必须同时满足两个就绪标志。启用简历时交叉核对 9 份代理配置与 3 个 basePath，拒绝注释和区块错位。仅验证项目模板，未启动独立简历服务 | scripts/dev/fullstack.property.test.mjs |
| 8083b9aa 74203dce | 属性 | 榜单站内外链接、查询参数、登录与停用策略 112 组，旧榜单地址单独检查重定向。随机推荐 64 组，会员与积分包渠道 8 组，缺少渠道不发订单。支付全程使用替身，生产模式校验使用临时配置 | src/services/toolIdentity.property.spec.ts src/services/toolCatalog.property.spec.ts src/composables/useToolRuntimeGate.spec.ts src/composables/useToolConsume.spec.ts src/services/apiCode.property.spec.ts scripts/check-catalog-properties.mjs scripts/check-static-http.mjs scripts/dev/fullstack.property.test.mjs |
| f45f7263 | 属性 | 四个分类名用相同工具路径定位分组，开窗、取消、用户关闭及重复响应时只导航一次。渠道响应全部拦截，未实际付款 | src/services/paymentNavigation.property.spec.ts scripts/check-navigation-properties.mjs scripts/check-catalog-properties.mjs |
| 6e2032d2 73a066d4 991c4599 | 属性 | 端口归属与旧 PID、64 种就绪轨迹、16 组权限、10 种字符输入和 100 组名称备注交叉修复。临时任务在普通、空格和中文路径驻留、记录 PID 与日志后退出 | scripts/dev/fullstack.property.test.mjs scripts/check-patch-properties.mjs |
| 0733eb95 | 属性 | 31 条手动路由和白名单不重复扣分。按钮、文字、SVG 和键盘的连续事件只发起一次校验，授权迟到时不执行过期操作。结论限于客户端，服务端重放不在此模型内 | src/composables/useToolConsume.spec.ts src/components/Tools/Video/VideoCompress/billing.property.spec.ts scripts/check-catalog-properties.mjs scripts/prove-invariants.py |
| dd3e5091 | 属性 | 默认标识、两种本地图片、原文和转义 SVG 共五种配置。每次点击登录只出现一个站内弹窗，取消后地址保持不变 | src/components/Layout/Header/Header.spec.ts scripts/check-layout-properties.mjs |
| 7f0c6c53 | 属性 | 四档宽度下透明背景本地绘制，键盘调整与 101 种整数比例互补，换图和清空阻断迟到响应。外部抠图效果不在这项前端交互修复内 | src/components/Tools/AI/AIMattingHub.property.spec.ts src/services/matting.spec.ts scripts/check-layout-properties.mjs |
| a358b381 | 属性 | 跨分组热门工具去重和站内外入口。缺失、空、一条和两条本站备案配置不能被其他站点的旧字段覆盖 | src/services/toolCatalog.property.spec.ts src/services/siteConfig.spec.ts scripts/check-catalog-properties.mjs |
| e2e18aae | 资料 | 删除旧回归记录的编辑决定，保留现行时间线完整性测试 | backend/likeadmin-go/server/admin/service/defaults/tools_changelog_property_test.go |
| 90304245 | 属性 | 现有全部游戏入口所属分类正确，内置 SVG 名称均有实际定义 | src/services/toolIdentity.property.spec.ts |
| 00755893 | 属性 | 两种语言的全屏进入与退出、输入框归属与键盘输入。Firefox 实测，Mac 无头 Chrome 拒绝全屏 | scripts/check-layout-properties.mjs |
| 7100b90e | 属性 | 上传透明 GIF 后四种屏宽均能解码，背景有多层 CSS 渐变且不引用任何外部图片地址 | scripts/check-layout-properties.mjs src/components/Tools/GifCompress/GifCompress.spec.ts |
| 5767cf1f 02326619 | 属性 | 头像背景、标题与循环框架在四档宽度可本地解码，完整循环后回到第一张 | scripts/check-layout-properties.mjs |
| 31df0715 | 资料 | 头像开发文档排版修订 | docs/avatar-tool-development.md |
| 56931b2c | 属性 | 编解码按钮换行后不重叠也不越界，不同文本编码和解码往返保持原文 | scripts/check-layout-properties.mjs |
