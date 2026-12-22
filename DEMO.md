# 绿色营地试用版

[打开试用版](https://greencamp-journal-ui-preview.abrahamkph7.workers.dev/)

本分支从 main 的 7eea17b 建立，包含需求文档分支的 38ae69b。入口沿用 index.html、src/main.ts 和 src/App.vue。构建使用 Node.js 22.13 以上的 22.x、npm 10。运行 npm ci、npm run test:demo、npm run test:ui、npm run test:worker、npm run build:demo。用 npx vite preview --config vite.preview.config.ts 查看本地版本。

## 数据与发布

preview/seed.mjs 从项目迁移文件新建示例库。preview/local.js 在浏览器中使用 SQLite 和原有请求处理函数。照片和数据库保存在当前浏览器的 IndexedDB，出行记录保存在本地存储。菜单中的「恢复示例数据」会清除当前浏览器内的试用记录。地图首页街道底图需要联网。路线离线预览见下文。请在同一标签页中编辑。各设备的记录互相独立。

仅将 dist-preview 静态资源通过 npx wrangler deploy -c wrangler.preview.jsonc 发布到 greencamp-journal-ui-preview。该配置没有正式域名、数据库、图片存储和账号绑定。禁止用正式发布命令发布试用版。切回 main 可继续使用原项目。

## 体验范围

回忆可切换单列和双列、滑动和长按照片、筛选、发布。原地图保留标点、分组和图层操作。徒步图鉴保留预设路线、轨迹、海拔、解锁、照片和关联资料。装备保留单件、清单和角色编辑入口。

首页加号可新建回忆、路线、装备、清单和出行。路线支持 GPX、KML、KMZ 单条轨迹导入。地图的徒步按钮可按区域查看路线。区域按样例范围匹配，未接入真实山体查询。出行可关联多条路线、分工、投票、拼车、采购、记录完成情况、按全员或乘客分摊费用、逐笔确认转账、关联已有回忆。费用只记录状态。同款装备按产品编号共用一张卡，详情里可切换规格和角色，在持有记录中增添规格、修改各来源数量和单价。角色卡、多人在线同步及全部产品规格尚未完成。

人物、分组、地点、出行和关联记录为示例。示例照片来自 [Unsplash](https://unsplash.com/license)，与标点实际景观无关。原图地址由 https://images.unsplash.com/photo- 和 preview/photos 下去除扩展名的文件名组成。

## 2026-12-20 本地路线预览

执行 `npm run build:demo` 和 `npx vite preview --config vite.preview.config.ts`。打开 http://127.0.0.1:5199/ 。选择百丈岭探雪、临安大树王国野路线或大雷山。显示「已缓存」后可断网重开。浏览器清理站点数据会移除本地记录和缓存。街道与全域卫星底图仍需网络。三条路线自带 Sentinel-2 真彩色影像，源影像分辨率 10 米，按地形经纬度范围重投影。影像编号见 README。Contains modified Copernicus Sentinel data 2025.离线打开地图可通过区域列表直达路线。

三维视图用 Three.js 绘制，平面地图沿用 MapLibre。轨迹曲线采用原始记录。地形来自 [Copernicus GLO-30](https://registry.opendata.aws/copernicus-dem/)，瓦片 N30 E118、N30 E119 和 N28 E120。按轨迹外接框外扩 72 个采样点，保留经纬度原点和一角秒间距，高程值保留两位小数。三维网格用双线性插值，间距不超过 10 米。仅作预览，不能用于判断悬崖或通行条件。

produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.

新建出行先选路线和角色，可带入已有清单，初始每个清单条目一件，规格、来源和携带人待分配。在「记录 → 路线与轨迹」勾选成员，再在同页导入轨迹。实走文件在本地路线库单独保留。照片标点存入本机 IndexedDB。

iOS 可在快捷指令中接收分享文件，依次做 Base64 编码、拷贝到剪贴板、打开本站 /#import，再点「粘贴轨迹」。仅适用于能交付文件的分享菜单。无此选项时先存入「文件」。手机需要可访问的 HTTPS 站点，电脑的回环地址无法直接用于手机。本次未部署。

网页入口 [/preview/terrain.html](http://127.0.0.1:5199/preview/terrain.html) 打开项目路线列表。选择路线查看 3D 地形。详情页左上返回，右上可编辑徒步记录或打开全局菜单。选点后点击「标点」使用地图编辑器，保存后标点关联当前路线。原有本机标点保留在「旧标点」。


图层设置使用项目共用底部浮窗。地图和路线共用卫星图层开关。关闭卫星时，平面地图显示标准地图，3D 地形显示分层设色。鼠标左键单击选点，左键拖动平移，右键拖动旋转，滚轮缩放。左下角显示 0.8–30 倍地图缩放，地图设置中可直接调整。平移后围绕新中心旋转。触屏单指旋转、双指缩放。通过曲线选点，按「围绕此点」切换原点，按「已锁定」或指南针复位。点击倍数切换 1、1.5、2、3 倍地形、影像和等高线。路线按原始轨迹线段在地形表面实时绘制，高程曲线数值不受夸张倍数影响。浏览器禁止读写 IndexedDB 时可临时标点，刷新后临时标点丢失。

免服务预览。完成 `npm run build:demo` 后执行 `node preview/standalone.mjs`，双击 `offline-preview/Greencamp-3D.html` 可断网查看三条预设路线。文件仅包含路线预览。右上角「完整项目」打开本机 5199 服务，需先启动服务。完整项目包含路线、出行、回忆、地图、装备。从路线详情点左上角返回可恢复主导航。本机文件与网页的标点存储相互独立。

网页默认在线高清，按缩放级别请求 Esri World Imagery。独立文件默认离线卫星。在线瓦片不写入离线包。右侧角度按钮循环切换俯视、35°、65°、85°。地图设置内可微调到 87°。

完整试用版读取本机数据库失败时，使用内置示例库继续显示当前模块。临时模式不会覆盖原有数据库和出行记录，关闭或刷新后临时改动会丢失。旧的 /preview/terrain.html#recovery 地址返回完整项目。
