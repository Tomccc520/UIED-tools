SET NAMES utf8mb4;
START TRANSACTION;

-- 按字节匹配连续三个半角问号或 U+FFFD，避免普通查询串和 utf8mb4_general_ci 下的表情误触发。
-- 沿用历史补丁的先后顺序，多个条件同时匹配时只应用第一项。
UPDATE la_system_auth_menu
SET menu_name = CASE
    WHEN menu_type = 'C' AND paths = 'workbench' THEN '工作台'
    WHEN menu_type = 'M' AND paths = 'permission' THEN '权限管理'
    WHEN menu_type = 'C' AND perms = 'system:admin:list' THEN '管理员列表'
    WHEN menu_type = 'A' AND perms = 'system:admin:detail' THEN '管理员详情'
    WHEN menu_type = 'A' AND perms = 'system:admin:add' THEN '管理员新增'
    WHEN menu_type = 'A' AND perms = 'system:admin:edit' THEN '管理员编辑'
    WHEN menu_type = 'A' AND perms = 'system:admin:del' THEN '管理员删除'
    WHEN menu_type = 'A' AND perms = 'system:admin:disable' THEN '管理员停用'
    WHEN menu_type = 'C' AND paths = 'role' THEN '角色管理'
    WHEN menu_type = 'A' AND perms = 'system:role:detail' THEN '角色详情'
    WHEN menu_type = 'A' AND perms = 'system:role:add' THEN '角色新增'
    WHEN menu_type = 'A' AND perms = 'system:role:edit' THEN '角色编辑'
    WHEN menu_type = 'A' AND perms = 'system:role:del' THEN '角色删除'
    WHEN menu_type = 'C' AND paths = 'menu' THEN '菜单管理'
    WHEN menu_type = 'A' AND perms = 'system:menu:detail' THEN '菜单详情'
    WHEN menu_type = 'A' AND perms = 'system:menu:add' THEN '菜单新增'
    WHEN menu_type = 'A' AND perms = 'system:menu:edit' THEN '菜单编辑'
    WHEN menu_type = 'A' AND perms = 'system:menu:del' THEN '菜单删除'
    WHEN menu_type = 'M' AND paths = 'organization' THEN '组织管理'
    WHEN menu_type = 'C' AND paths = 'department' THEN '部门管理'
    WHEN menu_type = 'A' AND perms = 'system:dept:detail' THEN '部门详情'
    WHEN menu_type = 'A' AND perms = 'system:dept:add' THEN '部门新增'
    WHEN menu_type = 'A' AND perms = 'system:dept:edit' THEN '部门编辑'
    WHEN menu_type = 'A' AND perms = 'system:dept:del' THEN '部门删除'
    WHEN menu_type = 'C' AND paths = 'post' THEN '岗位管理'
    WHEN menu_type = 'A' AND perms = 'system:post:detail' THEN '岗位详情'
    WHEN menu_type = 'A' AND perms = 'system:post:add' THEN '岗位新增'
    WHEN menu_type = 'A' AND perms = 'system:post:edit' THEN '岗位编辑'
    WHEN menu_type = 'A' AND perms = 'system:post:del' THEN '岗位删除'
    WHEN menu_type = 'M' AND paths = 'setting' THEN '系统设置'
    WHEN menu_type = 'M' AND paths = 'website' THEN '网站设置'
    WHEN menu_type = 'C' AND paths = 'information' THEN '网站信息'
    WHEN menu_type = 'A' AND perms = 'setting:website:save' THEN '保存配置'
    WHEN menu_type = 'C' AND paths = 'filing' THEN '网站备案'
    WHEN menu_type = 'A' AND perms = 'setting:copyright:save' THEN '备案保存'
    WHEN menu_type = 'C' AND paths = 'protocol' THEN '政策协议'
    WHEN menu_type = 'A' AND perms = 'setting:protocol:save' THEN '协议保存'
    WHEN menu_type = 'C' AND paths = 'dict' THEN '字典管理'
    WHEN menu_type = 'A' AND perms = 'setting:dict:type:add' THEN '字典类型新增'
    WHEN menu_type = 'A' AND perms = 'setting:dict:type:edit' THEN '字典类型编辑'
    WHEN menu_type = 'A' AND perms = 'setting:dict:type:del' THEN '字典类型删除'
    WHEN menu_type = 'C' AND paths = 'dict/data' THEN '字典数据管理'
    WHEN menu_type = 'A' AND perms = 'setting:dict:data:add' THEN '字典数据新增'
    WHEN menu_type = 'A' AND perms = 'setting:dict:data:edit' THEN '字典数据编辑'
    WHEN menu_type = 'A' AND perms = 'setting:dict:data:del' THEN '字典数据删除'
    WHEN menu_type = 'M' AND paths = 'system' THEN '系统维护'
    WHEN menu_type = 'C' AND paths = 'environment' THEN '系统环境'
    WHEN menu_type = 'C' AND paths = 'cache' THEN '系统缓存'
    WHEN menu_type = 'C' AND paths = 'journal' THEN '系统日志'
    WHEN menu_type = 'C' AND paths = 'storage' THEN '存储设置'
    WHEN menu_type = 'A' AND perms = 'setting:storage:edit' THEN '保存配置'
    WHEN menu_type = 'M' AND paths = 'ai_model_manage' THEN 'AI模型管理'
    WHEN menu_type = 'C' AND paths = 'ai_model' THEN 'AI抠图模型'
    WHEN menu_type = 'C' AND paths = 'ai_provider' THEN 'AI Provider 管理'
    WHEN menu_type = 'C' AND paths = 'ai_ability' THEN 'AI工具能力代理'
    WHEN menu_type = 'A' AND perms = 'setting:ai:model:save' THEN '保存配置'
    WHEN menu_type = 'M' AND paths = 'official_site' THEN '官网设置'
    WHEN menu_type = 'C' AND paths = 'hot_tools' THEN '热门工具'
    WHEN menu_type = 'A' AND perms = 'setting:website:hottools:save' THEN '保存配置'
    WHEN menu_type = 'C' AND paths = 'frontend_layout' THEN '前端布局'
    WHEN menu_type = 'A' AND perms = 'setting:website:layout:save' THEN '保存配置'
    WHEN menu_type = 'C' AND paths = 'sidebar' THEN '菜单设置'
    WHEN menu_type = 'A' AND perms = 'setting:website:sidebar:save' THEN '保存配置'
    WHEN menu_type = 'C' AND paths = 'header' THEN '头部设置'
    WHEN menu_type = 'A' AND perms = 'setting:website:header:save' THEN '保存配置'
    WHEN menu_type = 'C' AND paths = 'footer' THEN '页脚设置'
    WHEN menu_type = 'A' AND perms = 'setting:website:footer:save' THEN '保存配置'
    WHEN menu_type = 'C' AND paths = 'tools_catalog' THEN '工具主数据'
    WHEN menu_type = 'A' AND perms = 'setting:website:catalog:save' THEN '保存配置'
    WHEN menu_type = 'C' AND paths = 'seo' THEN 'SEO设置'
    WHEN menu_type = 'A' AND perms = 'setting:website:seo:save' THEN '保存配置'
    WHEN menu_type = 'M' AND paths = 'dev_tools' THEN '开发工具'
    WHEN menu_type = 'C' AND paths = 'code' THEN '代码生成器'
    WHEN menu_type = 'A' AND perms = 'gen:importTable' THEN '导入数据表'
    WHEN menu_type = 'A' AND perms = 'gen:genCode' THEN '生成代码'
    WHEN menu_type = 'A' AND perms = 'gen:downloadCode' THEN '下载代码'
    WHEN menu_type = 'A' AND perms = 'gen:previewCode' THEN '预览代码'
    WHEN menu_type = 'A' AND perms = 'gen:syncTable' THEN '同步表结构'
    WHEN menu_type = 'A' AND perms = 'gen:delTable' THEN '删除数据表'
    WHEN menu_type = 'A' AND perms = 'gen:detail' THEN '数据表详情'
    WHEN menu_type = 'M' AND paths = 'material' THEN '素材管理'
    WHEN menu_type = 'C' AND paths = 'index' AND component = 'material/index' THEN '素材中心'
    WHEN menu_type = 'C' AND paths = 'icons' AND component = 'material/icons' THEN '图标库'
    WHEN menu_type = 'M' AND paths = 'channel' THEN '渠道设置'
    WHEN menu_type = 'C' AND paths = 'h5' THEN 'H5设置'
    WHEN menu_type = 'M' AND paths = 'wx_oa' THEN '微信公众号'
    WHEN menu_type = 'C' AND paths = 'config' AND component = 'channel/wx_oa/config' THEN '公众号配置'
    WHEN menu_type = 'C' AND paths = 'weapp' THEN '微信小程序'
    WHEN menu_type = 'C' AND paths = 'wx_dev' THEN '微信开发平台'
    WHEN menu_type = 'A' AND perms IN ('channel:h5:save', 'channel:mp:save', 'channel:wx:save', 'channel:oa:save') THEN '保存设置'
    WHEN menu_type = 'M' AND paths = 'consumer' THEN '用户管理'
    WHEN menu_type = 'C' AND paths = 'lists' AND component = 'consumer/lists/index' THEN '用户列表'
    WHEN menu_type = 'C' AND paths = 'detail' AND component = 'consumer/lists/detail' THEN '用户详情'
    WHEN menu_type = 'A' AND perms = 'user:edit' THEN '用户编辑'
    WHEN id = 200 THEN '其它管理'
    WHEN id = 201 THEN '图库管理'
    WHEN id = 202 THEN '文件列表'
    WHEN id = 203 THEN '文件命名'
    WHEN id = 204 THEN '文件移动'
    WHEN id = 205 THEN '文件删除'
    WHEN id = 206 THEN '分类列表'
    WHEN id = 207 THEN '分类新增'
    WHEN id = 208 THEN '分类命名'
    WHEN id = 209 THEN '分类删除'
    WHEN id = 215 THEN '上传管理'
    WHEN id = 216 THEN '上传图片'
    WHEN id = 217 THEN '上传视频'
    ELSE menu_name
END
WHERE (LOCATE(0x3F3F3F, menu_name) OR LOCATE(0xEFBFBD, menu_name));

-- 名称与备注分别修复，保留管理员已维护的其他字段。
UPDATE la_system_auth_role SET name = '审核员' WHERE id = 1 AND (LOCATE(0x3F3F3F, name) OR LOCATE(0xEFBFBD, name));
UPDATE la_system_auth_role SET remark = '审核数据' WHERE id = 1 AND (LOCATE(0x3F3F3F, remark) OR LOCATE(0xEFBFBD, remark));
UPDATE la_system_auth_dept SET name = '默认部门' WHERE id = 1 AND (LOCATE(0x3F3F3F, name) OR LOCATE(0xEFBFBD, name));

UPDATE la_notice_setting
SET name = CASE id
    WHEN 1 THEN '登录验证码'
    WHEN 2 THEN '绑定手机验证码'
    WHEN 3 THEN '变更手机验证码'
    WHEN 4 THEN '找回登录密码验证码'
    ELSE name
END
WHERE id IN (1, 2, 3, 4) AND (LOCATE(0x3F3F3F, name) OR LOCATE(0xEFBFBD, name));

UPDATE la_notice_setting
SET remarks = CASE id
    WHEN 1 THEN '用户手机号码登录时发送'
    WHEN 2 THEN '用户绑定手机号码时发送'
    WHEN 3 THEN '用户变更手机号码时发送'
    WHEN 4 THEN '用户找回登录密码号码时发送'
    ELSE remarks
END
WHERE id IN (1, 2, 3, 4) AND (LOCATE(0x3F3F3F, remarks) OR LOCATE(0xEFBFBD, remarks));

-- 修复官网配置中常见中文文案乱码
UPDATE la_system_config SET value = '免费在线工具集' WHERE type = 'website' AND name = 'toolsSiteSlogan' AND (LOCATE(0x3F3F3F, value) OR LOCATE(0xEFBFBD, value));
UPDATE la_system_config SET value = '推荐工具' WHERE type = 'website' AND name = 'toolsSidebarRecommendTitle' AND (LOCATE(0x3F3F3F, value) OR LOCATE(0xEFBFBD, value));
UPDATE la_system_config SET value = '工具快捷入口' WHERE type = 'website' AND name = 'toolsFooterQuickTitle' AND (LOCATE(0x3F3F3F, value) OR LOCATE(0xEFBFBD, value));
UPDATE la_system_config SET value = '友情链接' WHERE type = 'website' AND name = 'toolsFooterFriendTitle' AND (LOCATE(0x3F3F3F, value) OR LOCATE(0xEFBFBD, value));
UPDATE la_system_config SET value = '官方媒体' WHERE type = 'website' AND name = 'toolsOfficialMediaTitle' AND (LOCATE(0x3F3F3F, value) OR LOCATE(0xEFBFBD, value));
UPDATE la_system_config SET value = '技术支持' WHERE type = 'website' AND name = 'toolsFooterSupportLabel' AND (LOCATE(0x3F3F3F, value) OR LOCATE(0xEFBFBD, value));
UPDATE la_system_config SET value = '[{"title":"官方入口","items":[{"name":"官网首页","link":"https://uiedtool.com/"},{"name":"AI工具箱","link":"https://uiedtool.com/tools/ai/toolbox"},{"name":"视频工具","link":"https://uiedtool.com/tools/video"},{"name":"更新日志","link":"https://uiedtool.com/changelog"}]},{"title":"社区内容","items":[{"name":"AI资讯","link":"https://hot.uied.cn/"},{"name":"设计导航","link":"https://hao.uied.cn/"},{"name":"UIED技术团队","link":"https://fsuied.com"},{"name":"关于我们","link":"https://uiedtool.com/about"}]}]' WHERE type = 'website' AND name = 'toolsFooterFriendSections' AND (LOCATE(0x3F3F3F, value) OR LOCATE(0xEFBFBD, value));
UPDATE la_system_config SET value = '[{"name":"知乎","link":"https://www.zhihu.com/org/uiedyong-hu-ti-yan-jiao-liu-xue-xi"},{"name":"小红书","link":"https://www.xiaohongshu.com/user/profile/5dc2ccb0000000000100ba83"},{"name":"微博","link":"https://weibo.com/u/7542146005"},{"name":"B站","link":"https://space.bilibili.com/3493135908866790?spm_id_from=333.1007.0.0"}]' WHERE type = 'website' AND name = 'toolsOfficialMediaLinks' AND (LOCATE(0x3F3F3F, value) OR LOCATE(0xEFBFBD, value));
UPDATE la_system_config SET value = '[{"title":"Adobe 正版全家桶可用AI","desc":"Adobe 正版全家桶可用AI","link":"https://universalbus.cn/?s=lPLG02aydo"},{"title":"Gemini3 可用 nanobanana","desc":"Gemini3 可用 nanobanana","link":"https://universalbus.cn/?s=lPLG02aydo"},{"title":"AI学习网站","desc":"每天逛一逛","link":"https://www.uied.cn/category/aigc/ai"},{"title":"免费AI生成PPT","desc":"AI智能生成PPT","link":"https://www.aippt.cn/?utm_type=Navweb&utm_source=bbdh&utm_page=aippt&utm_plan=ppt&utm_unit=AIPPT&utm_keyword=40471047"},{"title":"AIGC学习网站","desc":"UIED技术团队官网","link":"https://uied.cn/"},{"title":"AIGC工具","desc":"AI智能工具集合","link":"https://universalbus.cn/?s=lPLG02aydo"},{"title":"Midjourney绘画","desc":"AI绘画生成工具","link":"https://nf.video/czybtp/?gid=26"},{"title":"GPT-5.2","desc":"最新版GPT-5.2智能对话工具","link":"https://nf.video/oemcwv/?gid=18"},{"title":"ChatExcel表格","desc":"AI Excel 数据分析辅助工具","link":"https://www.chatexcel.com/#/home?partner_uuid=4227AB911C6531FF898C5E7BB54757E6"}]' WHERE type = 'website' AND name = 'toolsHotTools' AND (LOCATE(0x3F3F3F, value) OR LOCATE(0xEFBFBD, value));
UPDATE la_system_config SET value = '[{"badge":"推荐","text":"一人企业Vibe Coding社区！","link":"https://fsuied.com","gradient":"linear-gradient(to right,#6366f1,#e0e7ff,#edf2ff,#8b5cf6)"},{"badge":"热门","text":"GPT-5.4重回巅峰 智能对话","link":"https://nf.video/mbx1u6/?gid=18","gradient":"linear-gradient(to right,#ec4899,#fbe7ef,#fdf2f8,#f472b6)"},{"badge":"新品","text":"免费AI编程工具 Trae - 智能编码助手","link":"https://www.trae.com.cn/?utm_source=advertising&utm_medium=uied_ug_cpa&utm_term=hw_trae_uied","gradient":"linear-gradient(to right,#a855f7,#f3e8ff,#f5f3ff,#c084fc)"},{"badge":"新品","text":"腾讯元宝 智能对话新体验","link":"https://yuanbao.paluai.com/uied","gradient":"linear-gradient(to right,#ffc800,#ffed99,#fff8cc,#ffaa00)"},{"badge":"高效","text":"免费AI生成PPT - 一键生成演示文稿","link":"https://www.aippt.cn/?utm_type=Navweb&utm_source=bbdh&utm_page=aippt&utm_plan=ppt&utm_unit=AIPPT&utm_keyword=40471047","gradient":"linear-gradient(to right,#10b981,#d1fae5,#ecfdf5,#34d399)"},{"badge":"特惠","text":"Adobe 正版全家桶可用AI","link":"https://universalbus.cn/?s=lPLG02aydo","gradient":"linear-gradient(to right,#f97316,#ffedd5,#fff7ed,#fb923c)"},{"badge":"新品","text":"Gemini3 可用 nanobanana","link":"https://universalbus.cn/?s=lPLG02aydo","gradient":"linear-gradient(to right,#0ea5e9,#e0f2fe,#f0f9ff,#38bdf8)"}]' WHERE type = 'website' AND name = 'toolsBannerSlides' AND (LOCATE(0x3F3F3F, value) OR LOCATE(0xEFBFBD, value));

COMMIT;
