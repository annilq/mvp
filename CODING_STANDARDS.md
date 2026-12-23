# Coding standards

These are review rules for judgements a syntax check cannot make. Syntax and WXML structure are checked by `scripts/check.sh`.

## Cloud database writes

- Clear an object or array field with `db.command.remove()` (`$unset`), never `null`. pgdoc types `null` as a scalar and rejects a later object on the same field.
- Run every destructive guard before deleting records. Check the lock condition on the current data, then delete; never delete first and reject afterwards.

## UI and cloud permission alignment

- Every button or action exposed in WXML must correspond to an action the cloud function allows for that user. Do not render an affordance that can only fail a permission check.
- Error and loading states must not be nested inside a `wx:if` that depends on the business data they are reporting. When a fetch fails, the page shows the error and a recovery path.
