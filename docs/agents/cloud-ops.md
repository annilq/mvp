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

## Test data tagging

Test data is identified by a `qaTag` string field on the document. There is no collection schema or `isTestData` column: the five collections (`players`, `sessions`, `matches`, `ratings`, `tags`) are schemaless, and the `api` / `login` cloud functions never read or write `qaTag`. Records created by real users therefore have no `qaTag`.

Both test-data scripts read the single batch tag from [scripts/qa-seed/qa-tag.json](../../scripts/qa-seed/qa-tag.json) (`mvpis-qa-20261223`). When deploying `qa-seed`, deploy the whole `scripts/qa-seed` directory so the JSON file is included.

Every test-data script must stamp every document it inserts with its batch `qaTag`, and every cleanup must be scoped to that tag or to records associated with tagged players/sessions. Never delete with an empty query.

| Script | `qaTag` | Tagged collections | Cleanup |
|---|---|---|---|
| [scripts/qa-seed/index.js](../../scripts/qa-seed/index.js) | `mvpis-qa-20261223` | `players`, `sessions`, `matches`, `ratings`, `tags` | `cleanup` action, idempotent: `{ qaTag }` on `players` / `sessions` / `matches`; on `ratings` / `tags`, `{ qaTag }` OR `fromPlayerId` / `toPlayerId` in the tagged player IDs |
| [scripts/test-data.mjs](../../scripts/test-data.mjs) | `mvpis-qa-20261223` (shared) | `players`, `sessions`, `matches` (when ≥2 teams), `ratings`, `tags` | `reset --qa-only` (flag mandatory): deletes `matches` by `sessionId` of QA sessions, then all five collections by `{ qaTag }`, plus `ratings` / `tags` associated with tagged players |

Legacy data written before the tag unification (`qaTag: mvpis-qa-local`, `openid` starting with `qa_local_`, `_id` starting with `seed_`) is still recognized by `reset --qa-only` so existing local test data can be removed.

## Verification

- `bash scripts/check.sh` (or `npm run check` in `miniprogram/`) runs JS syntax, page/component file presence, and WXML tag balance. `scripts/install-hooks.sh` installs it as a pre-commit hook.
- `node scripts/test-data.mjs seed [teamCount]` creates a reusable QA-tagged test session; `node scripts/test-data.mjs reset --qa-only` deletes only QA-tagged records and refuses to run without `--qa-only`. Both confirmations happen in DevTools.

## Simulator automation quirks

- `wechatide -c DSH automation_evaluate` executes JS with `wx.cloud.callFunction` returning the raw `{ result: ... }` envelope. A cloud function's own response is therefore `r.result.result`, while `r.result` holds `{ ok, ... }`.
- `automation_element_action` selector `:nth-child` / `:not(.ghost)` resolves to the first matching element. Use data attributes or page methods via `automation_evaluate` for precise targeting.
