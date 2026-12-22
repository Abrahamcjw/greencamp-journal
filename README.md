# 绿色营地 · greencamp journal

## 项目资料

从[需求与决定](discovery/index.md)查找原答复，按[术语表](glossary.md)核对名称。[业务场景](business-experience.md)与[操作设计](design/README.md)说明适用条件。开发前查看[迁移对照](docs/migration.md)、[文件清单](docs/files.md)、[任务依赖](TASKS.md)与[工程规范](engineering/README.md)。

> 2026-12-20 更新见 [路线优先](adr/0011-route-first.md) 和 [离线验收](specs/offline-routes.md)。旧文中默认显示标点、路线可待定的规则已替换。 [本地试用版](DEMO.md) 已接入三条路线的离线地形、图文标点、出行选线和实走切换。正式服务与数据库未变。

线上地址为 [camping.606935.xyz](https://camping.606935.xyz)。登录后可查看和编辑。线上使用独立数据库 `greencamp-journal-db` 和图片存储桶 `greencamp-journal-media`。账号和密码校验值由 Cloudflare 管理。

## 项目定位与开发方式

绿色营地面向熟人小组和社团的徒步、露营活动。项目以路亚日记 V1 的成熟代码为来源，迁移两个项目共用的功能，再针对徒步露营业务定制，以缩短开发周期。绿色营地是独立产品，拥有独立仓库、部署、数据和账号。代码迁移不代表迁移来源项目的用户资料。

复用认证、图片管理、导航、地图、回忆、装备及通用界面组件。保留当前项目实际使用的能力，按新业务修改页面、接口和数据结构。路亚日记专属业务不纳入绿色营地的功能登记和产品需求。

常规版有回忆、地图、路线和装备四个入口。试用版以路线为首入口，另有出行。前后端分别登记已迁移、已定制、待定制、待新增和未考虑事项。详见 [现状清单](docs/current-state.md)。

正式环境关闭未登录只读访问。本地开发环境默认开放未登录只读访问。两者使用独立配置。

## 项目文档

- [AGENTS.md](AGENTS.md)：本项目独立开发、代码复用、检查及交付规则。
- [现状清单](docs/current-state.md)：基于实际前后端源码登记当前实现和计划变化。
- Discovery、ADR、Specs、TASKS 和术语表的职责见下文。

## 单账号多角色共创设计

2026-12-15 确定前期共用一个登录账号。角色作为共用业务参数，所有模块支持角色多选，提供独立角色卡，无需操作人署名。[出行](specs/outings.md)覆盖行前筹备、途中记录和行后回顾。[装备](specs/equipment.md)区分装备归属、携带和实际使用。详见[角色决策](adr/0006-shared-role-cards.md)。以下为产品规划，进度按版本分别记录。

地图与路线按 [决策 0009](adr/0009-map-trail-layers.md)和[决策 0011](adr/0011-route-first.md) 调整。默认地图按山脉地区展示区域和路线，普通标点需主动开启。一个 AOI 的详情可展示多条路线卡片，查看对应路线时才加载其轨迹和路线专属标点。

- [需求发现](discovery/README.md)记录社团使用场景、四个模块的现状和待确认问题。
- [架构决策记录](adr/README.md)记录账号、名册、出行及装备归属的设计选择和待定项。
- [功能规格](specs/README.md)列出保留、调整、新增功能与验收场景。
- [任务清单](TASKS.md)列出依赖和开发进度。[术语表](glossary.md)统一界面与业务用语。

路线按 [ADR 0010](adr/0010-unified-route-library.md) 规划统一路线库，保留预设路线，增加成员从现有新建入口导入 GPX、KMZ、KML 及按地理位置自动归档 AOI 的功能。导入和归档的实现范围见迁移对照。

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
