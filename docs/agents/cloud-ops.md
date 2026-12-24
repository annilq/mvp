# Cloud ops

Environment: `whoismvp-d5gv7x9b78f2ed337`, AppID `wxb34b388daa45d7b7`, PostgreSQL / database_v2 mode with document-DB compatibility (pgdoc).

## Deploy

Every edit under `miniprogram/cloudfunctions` requires a deploy; editing local files alone has no effect on the simulator or real device.

```bash
tcb fn deploy <name> --force --dir /Users/yunqi/Documents/develop/mvp/miniprogram/cloudfunctions/<name> \
  --runtime Nodejs24.11 --install-dependency false -e whoismvp-d5gv7x9b78f2ed337
```

Runtime must be `Nodejs24.11`. `Nodejs16.13` and `Nodejs20.19` crash before user code loads in this environment. Dependencies are installed locally (`npm install` in the function dir) and uploaded with the code; `--remote-npm-install` does not install them here. See ADR 0006.

`wechatide` cloud writes (`cloud_db_write_doc`, `cloud_fn_deploy`) may return `pending` with a `taskId`. Confirm in DevTools, then check with `wechatide -c DSH polling_task_result --task-id <taskId>`. Never re-send a write while its task is `pending`.

## Data and SDK boundaries

- Clearing an object or array field uses `db.command.remove()` (`$unset`), never `null`. pgdoc treats `null` as a scalar and rejects a later object written to the same field.
- Destructive deletes must be guarded before deletion, not after.
- `wx-server-sdk 2.6.3` cannot call `getTempFileURL` in PG mode (`SDK_UPGRADE_REQUIRED`). Document collections store stable `cloud://` fileIDs; the client converts them via `utils/api.js` `resolveAvatar` / `resolveAvatars`.
- Cloud storage `avatars` bucket has RLS policies for `authenticated` INSERT and SELECT on `storage.objects`; see ADR 0007.
- `db.collection(...).watch()` is unavailable in database_v2 (`EC_ERR_SYSTEM empty addr`). Both session and match pages use `utils/realtime.js` 4s active / 15s idle backoff polling (ADR 0008).
- `cloud_db_write_struct` `updateCollection` with `CreateIndexes` reports success but `listIndexes` still shows only the default `_id_` and `_openid_1` indexes in this pgdoc environment. Prefer pushing date filters into the query (`getDashboard` uses `endedAt: _.gte(start)`) and batching reads/writes over relying on custom indexes.

## Verification

- `bash scripts/check.sh` (or `npm run check` in `miniprogram/`) runs JS syntax, page/component file presence, and WXML tag balance. `scripts/install-hooks.sh` installs it as a pre-commit hook.
- `node scripts/test-data.mjs seed` creates a reusable test session; `node scripts/test-data.mjs reset` clears `sessions` and `matches`. Both confirmations happen in DevTools.

## Simulator automation quirks

- `wechatide -c DSH automation_evaluate` executes JS with `wx.cloud.callFunction` returning the raw `{ result: ... }` envelope. A cloud function's own response is therefore `r.result.result`, while `r.result` holds `{ ok, ... }`.
- `automation_element_action` selector `:nth-child` / `:not(.ghost)` resolves to the first matching element. Use data attributes or page methods via `automation_evaluate` for precise targeting.
