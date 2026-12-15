# 绿色营地现状清单

2026-12-15 ｜ 基于 `main` 的提交 [a1d6425](https://github.com/Abrahamcjw/greencamp-journal/commit/a1d6425d354b058290a77f9ff2c23b44f1fdbf2b) 核对主要前端入口、服务端和配置。以下为源码现状与已确认规划的对照，未进行线上数据检查或浏览器验收。

## 登记规则

- 已迁移：来源项目的通用能力已用于绿色营地。
- 已定制：已按徒步露营场景调整的实现。
- 待定制：现有能力需要按已确认需求修改。
- 待新增：已确认需要的独立能力，当前未实施。
- 未考虑：现有需求文档尚未覆盖的产品问题。仅在确认后进入相应任务。
- 前端与后端分别登记。具体文件的来源版本未逐项比对时，只记录本仓库实际实现，不推定其迁移历史。原项目专属业务不列入清单。

## 共用基础

| 功能 | 前端现状 | 后端现状 | 计划 |
| --- | --- | --- | --- |
| 登录 | [App.vue](../src/App.vue) 登录、退出、会话检查 | [auth.ts](../server/auth.ts)、[index.ts](../server/index.ts) 单账号、会话及写入检查 | 保留 |
| 部署与数据 | [package.json](../package.json) Vue、TypeScript、Vite、MapLibre GL | [wrangler.jsonc](../wrangler.jsonc) 独立 Worker、D1、R2 | 保留 |
| 导航与页面 | [navigationStack.ts](../src/ui/navigationStack.ts) 四个主入口、跨模块返回 | [index.ts](../server/index.ts) 对应接口 | 待定制：增加出行入口 |
| 媒体与接口 | [client.ts](../src/api/client.ts)、[media.ts](../src/ui/media.ts) 请求、图片处理 | [media.ts](../server/media.ts)、[media-links.ts](../server/media-links.ts) 上传、读取和关联 | 复用并扩展多角色补图 |
| 角色 | [装备角色组件](../src/components/equipment/OwnerChoice.vue) | [装备服务](../server/equipment/service.ts) 角色维护 | 待定制为共用角色库；角色卡待新增 |

正式配置的 `PUBLIC_READ_ACCESS=false`，登录后才可访问业务内容。本地 [wrangler.local.jsonc](../wrangler.local.jsonc) 设置为 `true`，仅作为开发模式。

## 业务模块

| 模块 | 前端已实现 | 后端已实现 | 待定制（前端／后端） | 待新增（前端／后端） |
| --- | --- | --- | --- | --- |
| 回忆 | [时间线、相册、发布和筛选](../src/views/MemoriesView.vue) | [回忆查询、保存、删除及点赞状态](../server/records/memory-posts.ts) | 卡片、编辑及筛选／角色关联、点赞角色 | 补图、留言、回复、出行入口／互动、角色关系和出行关联 |
| 地图 | [地图、标点、分类、关联资料](../src/views/MapView.vue) | [标点与分组、到访状态及查询](../server/map.ts) | 标点详情、角色筛选、默认地图数据分层／区分历史状态、个人到访及标点范围 | AOI、POI、区域内多路线卡片、按路线加载、到访登记、近况、留言／区域路线关系、分层查询及互动记录 |
| 徒步图鉴 | [预设路线、卫星底图、轨迹、海拔、解锁](../src/views/TrailsView.vue) | [预设路线及关联资料](../server/records/trails.ts)，[路线迁移](../migrations/0020_trail_presets.sql) | 解锁与关联卡片／按实际完成记录计算 | 历次出行、难度、近况、路线专属标点、AOI 路线入口、路线新建与导入／多次完成、难度计算、出行关系、路线专属查询、轨迹导入及自动归档 |
| 装备 | [装备、规格、归属、清单、详情](../src/views/EquipmentView.vue) | [装备服务](../server/equipment/service.ts)、[清单服务](../server/records/rigs.ts) | 产品、规格及角色浏览／产品、规格、来源库存结构 | 持有与使用记录、矩阵清单、分工／库存、携带和实际使用记录 |
| 出行 | 尚无独立主入口 | 已确认的新出行数据模型未实施 | 复用路线、回忆、地图、装备组件及通用服务 | 出行创建、列表、持续维护、筹备、报名、投票、拼车、采购、费用、回顾／出行关系、分工、费用计算与结算状态 |

业务变更及验收以 [Specs](../specs/README.md) 为准；实际进度以 [TASKS](../TASKS.md) 为准。徒步图鉴和户外装备分类是本项目已有定制。未来的角色共创和出行规划仍未实施。

## 当前未决定的事项

[Discovery](../discovery/README.md) 已确认 Q1–Q12 的产品范围。AOI、POI 和路线专属数据层见 [ADR 0009](../adr/0009-map-trail-layers.md)，尚未实施。统一路线库、轨迹导入与 AOI 自动归档见 [ADR 0010](../adr/0010-unified-route-library.md)，尚未实施；现有路线底图为构建时提供的文件。快捷新建已确认回忆、路线、装备、出行四种类型，排列待设计。出行记录与回忆布局，以及库存和费用的具体计算规则仍按相应 Specs 完善。其他可能的新需求尚未确认，当前不增加开发任务。
