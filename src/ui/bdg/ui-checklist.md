# BDG-UI 前端防跑偏验收清单

交付或合并任何前端页面前，逐项核对以下护栏：

1. **色彩与主题唯一源**：除 `tokens/*.css` 外，源码中无任何裸写 `#hex`、`rgb()`、`hsl()` 色值。
2. **明暗模式一致**：切换 `[data-theme="light"]` 与 `[data-theme="dark"]` 后，所有卡片边框、次级文字与焦点环清晰可见。
3. **布局骨架未篡改**：页面沿用 `frontend-lock.json` 锁定的 L2 Shell，未擅自引入冲突的顶栏/侧栏组合。
4. **组件与图标白名单**：未引入 `frontend-lock.json` 之外的新 UI 组件库或第二套图标库。
5. **反 AI 味底线**：无装饰性 emoji、无大面积紫蓝渐变、无未经批准的 3D/光晕/粒子特效。
6. **自动扫描通过**：已执行 `python -X utf8 scripts/check_guardrails.py --target <项目目录>` 且退出码为 `0`。
