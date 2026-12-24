# 同步采用退避轮询，不使用数据库 watch

选人页和记分页需要多人实时看到彼此的操作。当前云环境是 PostgreSQL / database_v2 模式，客户端 `db.collection(...).watch()` 在 `initWatch` 阶段报 `EC_ERR_SYSTEM empty addr`，CloudBase 文档明确说明 `watch()` 仅原云数据库环境可用，database_v2 下不可用。

因此两页统一用 [utils/realtime.js](../../miniprogram/utils/realtime.js) 轮询云函数 `getSession` / `getMatch`：活跃（30 秒内有操作）每 4 秒、空闲每 15 秒一次，busy 防重入，在 `onShow` 启动、`onHide`/`onUnload` 关闭。这样不开放集合直读权限、不引入新 SDK，与现有云函数边界一致。代价是约 4 秒的可见延迟和更低的云函数调用量；若以后迁到支持 `watch()` 的原云数据库环境，可只替换 `utils/realtime.js` 的推送实现。

> 2026-12-24 修订：原 1.5 秒固定轮询调为 4s/15s 活跃度退避，在保持多人同步的同时降低场边设备的电量与云函数调用量。
