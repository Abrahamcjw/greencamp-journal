# 绿色营地 · greencamp journal

线上地址为 [camping.606935.xyz](https://camping.606935.xyz)。登录后可查看和编辑。线上使用独立数据库 `greencamp-journal-db` 和图片存储桶 `greencamp-journal-media`。账号和密码校验值由 Cloudflare 管理。

## 单账号多角色共创设计

2026-12-15 确定前期共用一个登录账号。角色作为共用业务参数，所有模块支持角色多选，提供独立角色卡，无需操作人署名。[出行](specs/outings.md)覆盖行前筹备、途中记录和行后回顾。[装备](specs/equipment.md)区分装备归属、携带和实际使用。详见[角色决策](adr/0006-shared-role-cards.md)。以下为产品规划，具体功能尚未实施。

- [需求发现](discovery/README.md)记录社团使用场景、四个模块的现状和待确认问题。
- [架构决策记录](adr/README.md)记录账号、名册、出行及装备归属的设计选择和待定项。
- [功能规格](specs/README.md)列出保留、调整、新增功能与验收场景。
- [任务清单](TASKS.md)列出依赖和开发进度。[术语表](glossary.md)统一界面与业务用语。

## 本地开发

本地版包含回忆、地图、徒步图鉴和装备。图鉴展示预设路线。登录后可记录首次解锁日期、同行人、照片和备注，也可关联标点、回忆、单件装备和装备清单。数据库和媒体文件保存在本项目的 `.wrangler/state/` 中。

预设路线由数据库迁移写入 `trails`。每条路线使用固定的 `id`，填写 `name`、`location`、`track`、`sort_order` 和 `updated_at`，将旧字段 `url` 设为空字符串。`track` 保存 WGS84 经纬度坐标数组，顺序为经度、纬度。`distance_km` 和 `ascent_m` 分别表示里程和累计爬升，可留空。更新轨迹时保留原有编号及徒步记录。

路线卡片从 `src/assets/trails/<id>.webp` 读取 960 × 480 像素的卫星底图。底图按 `TrailMap.vue` 的墨卡托投影范围裁切，轨迹线和起终点由页面绘制。变更轨迹范围时需同步更新底图。影像来自[哨兵二号卫星地表反射率数据](https://registry.opendata.aws/sentinel-2-l2a-cogs/)，使用真彩色波段合成图。Contains modified Copernicus Sentinel data 2025.

| 路线 | 影像编号 |
| --- | --- |
| 百丈岭探雪 | `S2B_50RPU_20250415_0_L2A` |
| 临安大树王国野路线 | `S2B_50RQU_20250402_0_L2A` |
| 大雷山 | `S2A_51RTN_20250320_1_L2A` |

使用 Node.js 22.13 或更高的 22.x 版本和 npm 10。首次安装运行 `npm ci`，再运行 `npm run db:local` 初始化本地数据库。

在两个终端分别运行 `npm run dev:api` 和 `npm run dev`。浏览器打开 [本地开发页](http://127.0.0.1:5197/)。本地接口使用 8797 端口，默认允许只读访问。编辑时从菜单进入「管理登录」。本机开发账号见 `.wrangler/local-login.txt`，验证配置见 `.dev.vars`。这两个文件仅保存在本机。

`npm run build` 将前端生成到 `dist/`。正式发布使用 `wrangler.jsonc`。有新数据库变更时，先运行 `npx wrangler d1 migrations apply DB --remote -c wrangler.jsonc`，再运行 `npm run deploy`。
