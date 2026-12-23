# 云存储头像上传需配置 RLS 策略

头像文件存在云存储 `avatars` 桶（桶 ID `7768-whoismvp-d5gv7x9b78f2ed337-1573596498`），`players.avatarUrl` 存 `cloud://` fileID。

这个环境使用 PostgreSQL 模式，存储权限由 `storage.objects` 的 RLS 控制，默认拒绝所有客户端写入。只创建桶会让 `wx.cloud.uploadFile` 报 `STORAGE_PERMISSION_DENIED`，需要为 `authenticated` 角色配置 `INSERT` 和 `SELECT` 策略。策略已通过 SQL 建好，是云端一次性配置，不随代码部署，重建环境时要重新执行。
