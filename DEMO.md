# 绿色营地试用版

[打开试用版](https://greencamp-journal-ui-preview.abrahamkph7.workers.dev/)

本分支从 main 的 7eea17b 建立，包含需求文档分支的 38ae69b。入口沿用 index.html、src/main.ts 和 src/App.vue。构建使用 Node.js 22.13 以上的 22.x、npm 10。运行 npm ci、npm run test:demo、npm run test:ui、npm run test:worker、npm run build:demo。用 npx vite preview --config vite.preview.config.ts 查看本地版本。

## 数据与发布

preview/seed.mjs 从项目迁移文件新建示例库。preview/local.js 在浏览器中使用 SQLite 和原有请求处理函数。照片和数据库保存在当前浏览器的 IndexedDB，出行记录保存在本地存储。菜单中的「恢复示例数据」会清除当前浏览器内的试用记录。地图需要联网。请在同一标签页中编辑。各设备的记录互相独立。

仅将 dist-preview 静态资源通过 npx wrangler deploy -c wrangler.preview.jsonc 发布到 greencamp-journal-ui-preview。该配置没有正式域名、数据库、图片存储和账号绑定。禁止用正式发布命令发布试用版。切回 main 可继续使用原项目。

## 体验范围

回忆可切换单列和双列、滑动和长按照片、筛选、发布。原地图保留标点、分组和图层操作。徒步图鉴保留预设路线、轨迹、海拔、解锁、照片和关联资料。装备保留单件、清单和角色编辑入口。

首页加号可新建回忆、路线、装备、清单和出行。路线支持 GPX、KML、KMZ 单条轨迹导入。地图的徒步按钮可按区域查看路线。区域按样例范围匹配，未接入真实山体查询。出行可关联多条路线、分工、投票、拼车、采购、记录完成情况、按全员或乘客分摊费用、逐笔确认转账、关联已有回忆。费用只记录状态。同款装备按产品编号共用一张卡，详情里可切换规格和角色，在持有记录中增添规格、修改各来源数量和单价。角色卡、多人在线同步及全部产品规格尚未完成。

人物、分组、地点、出行和关联记录为示例。示例照片来自 [Unsplash](https://unsplash.com/license)，与标点实际景观无关。原图地址由 https://images.unsplash.com/photo- 和 preview/photos 下去除扩展名的文件名组成。
