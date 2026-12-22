# 编码规范

前端沿用 Vue 和 TypeScript。页面入口由 [navigationStack.ts](../src/ui/navigationStack.ts) 管理。复用已有选择、编辑和地图组件。公共名称见[术语表](../glossary.md)。

服务端写入检查编辑权限。角色编号仅表达业务关系。数据库变更保留原编号与外部引用，通过 migrations 增量实施。
