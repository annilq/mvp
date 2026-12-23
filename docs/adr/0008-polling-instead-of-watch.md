# 同步采用 1.5 秒轮询，不使用数据库 watch

选人页和记分页需要多人实时看到彼此的操作。当前云环境是 PostgreSQL / database_v2 模式，客户端 `db.collection(...).watch()` 在 `initWatch` 阶段报 `EC_ERR_SYSTEM empty addr`，CloudBase 文档明确说明 `watch()` 仅原云数据库环境可用，database_v2 下不可用。

因此两页统一用 1.5 秒轮询云函数 `getSession` / `getMatch`，在 `onShow` 启动、`onHide`/`onUnload` 关闭，并加防重入保护。这样不开放集合直读权限、不引入新 SDK，与现有云函数边界一致。代价是约 1.5 秒的可见延迟和相应的云函数调用量；若以后迁到支持 `watch()` 的原云数据库环境，可只替换 [utils/realtime.js](../../miniprogram/utils/realtime.js) 的推送实现。
