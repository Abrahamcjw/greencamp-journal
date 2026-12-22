# 绿色营地迁移对照

核对范围为 080263a 和当前工作区。对照[文件清单](files.md)、[原始任务与依赖](../TASKS.md)、[决策索引](../adr/README.md)。编号沿用原任务。表中“未核对”表示尚无该项验收结果。代码存在只说明已有实现。

## 运行范围

- 常规版由 [App.vue](../src/App.vue) 进入。[导航定义](../src/ui/navigationStack.ts)的 rootTabs 是回忆、地图、路线、装备。请求由 [服务入口](../server/index.ts) 分发。未找到出行模块的服务端接口。旧 trips 文件名不足以证明支持新出行。
- [试用版](../DEMO.md)使用 demoTabs，顺序为路线、出行、回忆、地图、装备。[浏览器数据库](../preview/local.js)与[出行状态](../src/preview/state.ts)分开保存。跨设备共享未实现。
- [独立离线演示](../src/preview/TerrainPreview.vue)单独运行。其标点与项目数据库分开。三者的测试和数据分别记录。

## 任务与实现

| 任务 | 已有实现或资料 | 仍缺的实现或核对 |
| --- | --- | --- |
| 01 旧资料 | migrations 保存表结构演变 | 未核对正式资料的缺失角色及引用 |
| 02 共用角色 | server/equipment 有装备角色，试用版可选成员 | 跨模块角色库和角色卡未整体验收 |
| 03 角色关系 | src/preview/model.ts 区分报名、参与及完成 | 未核对各类内容的多人关联和更正 |
| 04 出行 | 试用版 Outing 有独立编号和路线数组 | 缺共享保存及重复提交验证 |
| 05 互动 | server/records/memory-posts.ts 处理回忆 | 各对象留言、回复与角色撤回待核对 |
| 06 回忆 | src/views/MemoriesView.vue 与回忆服务 | 出行关联及按角色筛选待验 |
| 07 地图 | src/views/MapView.vue、server/map.ts | 多人到访和本次出行的关系待验 |
| 08 解锁 | server/records/trails.ts 有路线记录，试用版按路线保存完成人 | 历次出行与成员更正未联合验收 |
| 09 装备 | src/views/EquipmentView.vue 和 server/equipment | 角色库存与历史使用快照待验 |
| 10 路线详情 | src/views/TrailsView.vue、src/preview/ReliefMap.vue | 实走后预设小卡、跨页返回及角色关联待验 |
| 11 联合验收 | tests 有页面和服务测试 | 缺旧资料经角色卡跨模块更正的完整结果 |
| 12 组织出行 | src/preview/OutingsView.vue 有报名、投票、拼车 | 常规版缺入口，退出及改选后共享结果待验 |
| 13 携带 | 试用版 StockPanel.vue、Carry | 样品间与个人同规格数量核对待验 |
| 14 清单 | 试用版出行有 checklist | 复制后重置分工及多人编辑待验 |
| 15 费用 | 试用版 model.ts 在实际参与人为空时使用报名人，再排除自行前往者 | 对照 0007 核对未到场、司机、跨车分摊及结清 |
| 16 回顾 | 试用版记录阶段、完成日期、笔记 | 出行与回忆、装备使用的共享关联待验 |
| 17 全程验收 | 试用版可在同一浏览器操作 | 缺两台设备从报名到结算的联合验收 |
| 18 区域与标点 | server/map.ts 写入 markers 和 trail_markers，路线按关联读取 | 共用编辑器已接入。专属标点是否从普通查询排除仍需核对 |
| 19 导入归档 | src/preview/import.ts、TrackInput.vue 处理试用导入 | 正式路线库的区域归档、重复文件与原编号保留待验 |

[决策 0011](../adr/0011-route-first.md)同时影响 04、08、10、12、18、19。按[离线规格](../specs/offline-routes.md)另核对海拔来源、真机定位和文件交接。尚未通过全部验收的任务保留未勾选状态。
