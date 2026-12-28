# Coding standards

These are review rules for judgements a syntax check cannot make. Syntax and WXML structure are checked by `scripts/check.sh`.

## Cloud database writes

- Clear an object or array field with `db.command.remove()` (`$unset`), never `null`. pgdoc types `null` as a scalar and rejects a later object on the same field.
- Run every destructive guard before deleting records. Check the lock condition on the current data, then delete; never delete first and reject afterwards.

## Test data tagging

- Every document inserted by a test-data script must carry a batch `qaTag` field so it can be removed without touching real players. See `docs/agents/cloud-ops.md` for current tag values and per-collection coverage.
- All test-data scripts share one tag source, `scripts/qa-seed/qa-tag.json`; do not hardcode a second tag value in another script.
- Cleanup must be scoped to `qaTag` (or to the IDs of records already tagged), never an empty query, and should be idempotent so it can be repeated before launch.

## Score ledger

- Every participant write must preserve `points === pts1 + 2*pts2 + 3*pts3` (see `docs/adr/0010-score-breakdown-invariant.md`). Never decrement `points` alone or clamp it to 0; reject with `INSUFFICIENT_POINTS` when no breakdown covers the deduction.
- Put `ended: false` and, for adjustments, `parts.<id>.active === true` into the database `where` clause, not only in the cloud function's in-memory snapshot.

## UI and cloud permission alignment

- Every button or action exposed in WXML must correspond to an action the cloud function allows for that user. Do not render an affordance that can only fail a permission check.
- Error and loading states must not be nested inside a `wx:if` that depends on the business data they are reporting. When a fetch fails, the page shows the error and a recovery path.
