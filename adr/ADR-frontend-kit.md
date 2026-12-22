# ADR: 前端设计系统与资产锁定（greencamp-journal）

- **状态**：`Proposed`（须经人工审阅确认后改为 `Accepted`）
- **来源母仓**：`BDG-UI v0.2.0`
- **装配方式**：源码拷贝（与母仓解耦）

## 1. 项目前端画像

- 框架：`vue`
- 产品形态：`apple-liquid-glass`
- 视觉调性：请求 `liquid-glass` → 生效 `liquid-glass`
- 信息密度：`balanced`（`bdg-density-balanced`）
- 动效预算：请求 `subtle-functional` → 生效 `subtle-functional`

## 2. 确定性锁定清单

- L1 主题 Token：`token-apple-liquid-glass`
- L2 布局骨架：`shell-ios-liquid-glass`
- L3 业务区块：`block-ios-glass-sheet`
- L4 微动效：`accent-ios-spring`（单页上限 3）

## 4. 强制禁令（防 AI 自由发挥红线）

- 禁止在组件或页面样式中裸写 hex / rgb / hsl 色值，必须使用 L1 语义 CSS 变量
- 禁止引入 frontend-lock.json 之外的第二套 UI 组件库或第二套图标库
- 禁止使用大面积高饱和紫蓝渐变背景、霓虹发光阴影或装饰性 emoji
- 禁止擅自修改 L2 布局骨架断点与网格结构；确需变更须先起草 Proposed ADR
- 所有可点击交互控件最小触控热区不得小于 44px（--touch-target-min）
- 禁止混入直角中后台数据表格或非同心圆角卡片
- 玻璃层之上必须保持足够文字对比度，禁止在无背景模糊的纯透明层放置正文

## 5. 变更流程

仅允许在已拷贝源码上绑定业务数据与替换文案。若需引入清单外组件库、改动视觉主题或布局骨架，必须新建 `Proposed ADR` 经人工确认。
