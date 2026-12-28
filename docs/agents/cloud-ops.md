# Cloud ops

Environment: `whoismvp-d5gv7x9b78f2ed337`, AppID `wxb34b388daa45d7b7`, PostgreSQL / database_v2 mode with document-DB compatibility (pgdoc).

## Deploy

Every edit under `miniprogram/cloudfunctions` requires a deploy; editing local files alone has no effect on the simulator or real device.

```bash
tcb fn deploy <name> --force --dir miniprogram/cloudfunctions/<name> \
  --runtime Nodejs24.11 --install-dependency false -e whoismvp-d5gv7x9b78f2ed337
```

Runtime must be `Nodejs24.11`. `Nodejs16.13` and `Nodejs20.19` crash before user code loads in this environment. Dependencies are installed locally (`npm install` in the function dir) and uploaded with the code; `--remote-npm-install` does not install them here. See ADR 0006.

`wechatide` cloud writes (`cloud_db_write_doc`, `cloud_fn_deploy`) may return `pending` with a `taskId`. Confirm in DevTools, then check with `wechatide -c DSH polling_task_result --task-id <taskId>`. Never re-send a write while its task is `pending`.

## Upload development version

`npm run upload` uses `miniprogram-ci` with the code upload private key to upload a development version without opening DevTools:

```bash
npm install                       # installs miniprogram-ci
npm run upload -- --dry-run       # validate config/key without uploading
npm run upload                    # upload, version defaults to 1.0.YYYYMMDD
npm run upload -- --version 1.2.3 --desc "release note" --robot 2
```

`UPLOAD_KEY` comes from `.env.local` (or falls back to the non-secret default in `.env.local.example`), pointing to `private.wxb34b388daa45d7b7.key` at the repo root; `private.*.key` is gitignored. The script compiles `miniprogram/` using its `project.config.json` and uses `robot` 1 by default (1~30). Enable the IP whitelist in 微信公众平台 → 开发设置 → 小程序代码上传 for the uploader's egress IP.

WeChat has no API to set a version as 体验版: after uploading, an admin must pick it in 微信公众平台 → 管理 → 版本管理 → 开发版本 → 选为体验版.

## Avoiding MCP approval popups

DevTools prompts for authorization/confirmation on `wechatide` cloud writes and deploys. To keep bulk operations out of the MCP path:

- Batch DB writes belong in a cloud function using `wx-server-sdk` (`scripts/qa-seed/index.js` is the canonical example), invoked via `tcb fn invoke qa-seed -e whoismvp-d5gv7x9b78f2ed337 --data '<json>'`. `tcb` CLI is already logged into this environment; no per-call DevTools confirmation and no local `SecretId` / `SecretKey` are needed.
- Do not let an agent call `cloud_db_write_doc` in a loop. `scripts/test-data.mjs` is a thin CLI wrapper over `qa-seed` for exactly this reason.
- Keep the `wechatide` client name fixed (`DSH`), and reuse the CLI access token (`--token`) after one authorization if token validation is enabled. For DSH-level MCP approval dialogs, use the `danger-full-access` preset (`approval: never`) or allow specific tools in settings.
- If a local SDK script ever needs Tencent Cloud credentials, use a least-privilege sub-account key in `.env.local` (now gitignored) rather than committing secrets or putting them in MCP config; interactive IDE auth should stay OAuth-first.

## Data and SDK boundaries

- Clearing an object or array field uses `db.command.remove()` (`$unset`), never `null`. pgdoc treats `null` as a scalar and rejects a later object written to the same field.
- Destructive deletes must be guarded before deletion, not after.
- `wx-server-sdk 2.6.3` cannot call `getTempFileURL` in PG mode (`SDK_UPGRADE_REQUIRED`). Document collections store stable `cloud://` fileIDs; the client converts them via `utils/api.js` `resolveAvatar` / `resolveAvatars`.
- Cloud storage `avatars` bucket has RLS policies for `authenticated` INSERT and SELECT on `storage.objects`; see ADR 0007. Player avatars use `avatars/<openid>-<ts>.<ext>`, feedback attachments use `avatars/feedback/<openid>-<ts>-<i>.<ext>` and are validated by `submitFeedback` against the uploader's openid.
- `db.collection(...).watch()` is unavailable in database_v2 (`EC_ERR_SYSTEM empty addr`). Both session and match pages use `utils/realtime.js` 4s active / 15s idle backoff polling (ADR 0008).
- Score writes enforce `points === pts1 + 2*pts2 + 3*pts3` via conditional updates guarded by `ended: false` and `active: true` (ADR 0010). `scripts/qa-seed/index.js` splits seeded points into `pts1`/`pts2`/`pts3` accordingly; historical records without `pts1` are not auto-migrated.
- `cloud_db_write_struct` `updateCollection` with `CreateIndexes` reports success but `listIndexes` still shows only the default `_id_` and `_openid_1` indexes in this pgdoc environment. Prefer pushing date filters into the query (`getDashboard` uses `endedAt: _.gte(start)`) and batching reads/writes over relying on custom indexes.

## Test data tagging

Test data is identified by a `qaTag` string field on the document. There is no collection schema or `isTestData` column: the six business collections (`players`, `sessions`, `matches`, `ratings`, `tags`, `feedbacks`) are schemaless, and the `api` / `login` cloud functions never read or write `qaTag`. QA scripts only seed the first five; `feedbacks` holds real user submissions only. Records created by real users therefore have no `qaTag`.

Both test-data scripts read the single batch tag from [scripts/qa-seed/qa-tag.json](../../scripts/qa-seed/qa-tag.json) (`mvpis-qa-20261223`). Install dependencies locally (`npm install --prefix scripts/qa-seed`) and deploy the whole `scripts/qa-seed` directory so `qa-tag.json` and `node_modules` are included:

```bash
tcb fn deploy qa-seed --force --dir scripts/qa-seed \
  --runtime Nodejs24.11 --install-dependency false -e whoismvp-d5gv7x9b78f2ed337
```

Every test-data script must stamp every document it inserts with its batch `qaTag`, and every cleanup must be scoped to that tag or to records associated with tagged players/sessions. Never delete with an empty query.

| Script | `qaTag` | Tagged collections | Cleanup |
|---|---|---|---|
| [scripts/qa-seed/index.js](../../scripts/qa-seed/index.js) | `mvpis-qa-20261223` | `players`, `sessions`, `matches`, `ratings`, `tags` | `seed` (full QA dataset) / `seedLight` (lightweight `teamCount` session) / `cleanup` (idempotent): deletes QA-tagged and legacy records, plus `matches` by QA `sessionId` and `ratings` / `tags` associated with tagged players |
| [scripts/test-data.mjs](../../scripts/test-data.mjs) | `mvpis-qa-20261223` (shared) | `players`, `sessions`, `matches` (when ≥2 teams), `ratings`, `tags` | Thin CLI wrapper invoking `qa-seed` `cleanup` via `tcb fn invoke`; `reset --qa-only` requires the flag and deletes QA-tagged/legacy records only |

Legacy data written before the tag unification (`qaTag: mvpis-qa-local`, `openid` starting with `qa_local_`, `_id` starting with `seed_`) is still recognized by `reset --qa-only` so existing local test data can be removed.

## Verification

- `bash scripts/check.sh` (or `npm run check` in `miniprogram/`) runs JS syntax, page/component file presence, and WXML tag balance. `scripts/install-hooks.sh` installs it as a pre-commit hook.
- `node scripts/test-data.mjs seed [teamCount]` creates a reusable QA-tagged test session (`qa-seed` `seedLight`); `node scripts/test-data.mjs reset --qa-only` deletes only QA-tagged records (`qa-seed` `cleanup`) and refuses to run without `--qa-only`. Both run in the cloud function via `tcb fn invoke` with no DevTools confirmation popups.

## Simulator automation quirks

- `wechatide -c DSH automation_evaluate` executes JS with `wx.cloud.callFunction` returning the raw `{ result: ... }` envelope. A cloud function's own response is therefore `r.result.result`, while `r.result` holds `{ ok, ... }`.
- `automation_element_action` selector `:nth-child` / `:not(.ghost)` resolves to the first matching element. Use data attributes or page methods via `automation_evaluate` for precise targeting.
