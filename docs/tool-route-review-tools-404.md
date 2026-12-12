# UI/UX 审查工具入口返回 404

2026-12-11。归属 UIED-Tools 前台路由与发布。

## 复现

- HAO UIED 收录 #81 指向 `/tools/design/review-tools`，原描述是设计走查和审查工具集合。 [收录记录](https://hao.uied.cn/api/websites/81)
- 旧地址与带尾斜杠的地址通过正常 HTTPS 校验后都返回 HTTP 404。页面标题和主标题均显示「页面不存在」。 [旧入口](https://uiedtool.com/tools/design/review-tools)
- 正式站点地图、当前 Vue 路由及本地工具箱路由历史均未发现这个入口或同用途的新版集合页。旧地址可追溯到 HAO UIED 的历史收录数据。目前没有证据能确认它曾作为工具箱页面上线。 [正式站点地图](https://uiedtool.com/sitemap.xml)
- 设计尺寸规范和色彩对比度检测是可访问的独立工具，分别覆盖尺寸参考和颜色可访问性检查。 [设计尺寸规范](https://uiedtool.com/tools/design/spec) · [色彩对比度检测](https://uiedtool.com/tools/design/contrast-checker)

## 开发验收

确认原集合是否应继续提供。若恢复页面，原路径应直接返回 200，并有对应标题、内容和规范地址。若有经核实的同用途现行页面，旧地址应返回 301，最终页面应返回 200，站点地图和 HAO UIED 收录应使用最终规范地址。用正常的 HTTPS 校验回读。
