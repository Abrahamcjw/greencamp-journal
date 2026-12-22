# 模块设计

[应用入口](../src/App.vue)根据运行模式选择导航。[出行页面](../src/preview/OutingsView.vue)使用[出行模型](../src/preview/model.ts)和[状态存储](../src/preview/state.ts)。members 是报名人，actual 是实际参与人，completed 按路线保存完成人。清单与费用属于出行。

[地图服务](../server/map.ts)的 createMarker 接收 trail_id，写入 markers 并建立 trail_markers 关联。[路线查询](../server/records/trails.ts)读取关联。共用编辑入口不决定标点的显示范围。核对普通地图、目标路线、其他路线三处查询结果。

[独立演示](../src/preview/TerrainPreview.vue)在浏览器保存标点，未自动写入项目数据库。
