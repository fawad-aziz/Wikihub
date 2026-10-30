# M23: Security review checklist

Run as part of M23 ("Hardening and cutover tooling") before the cutover
(describe in `docs/cutover.md`). Every item names the test or code that
proves it; the tests are part of `pnpm verify`.

## XSS corpus (NF-02)

Rendered HTML passes an allowlist sanitiser. The corpus in
`packages/markdown/test/xss.test.ts` covers 28 payloads: `<script>`
(including `<svg>`/`<math>`/`<template>` wrappers), event handlers
(`onerror`, `onload`, `ontoggle`, `onfocus`, `onstart`),
`javascript:` URLs (upper case, tab, numeric-entity and `data:text/html`
variants), and the element allowlist (`<iframe>`, `<object>`, `<embed>`,
`<base>`, `<meta>`, `<link>`, `<form>`, `<style>`, `<svg>`). Status:
passing in `pnpm verify`.

## Path traversal

- `packages/core/test/paths.test.ts` and `packages/core/test/codec.test.ts`
  pin `normalizeWikiPath` and the title/filename codec against traversal
  and reserved-name input.
- `packages/storage` resolves every path inside the repo root; `core` and
  `markdown` contain no I/O, so no path can escape through them.
- The attachment route
  (`apps/web/src/app/attachments/[file]/route.ts`) rejects any file name
  containing `/`, `\` or starting with `.` with a 404 before touching the
  store.

## CSRF

- The session cookie is `HttpOnly`, `SameSite=Strict` and `Secure` in
  production (`sessionCookieAttributes` in `apps/web/src/lib/auth-edge.ts`),
  so cross-site requests never carry it.
- The only user write route (`POST /api/pages`) answers 415 to any
  non-JSON content type (`apps/web/test/write-route.test.ts`), which blocks
  classic cross-site form posts even if a cookie were sent.
- Server actions (`apps/web/src/actions/*.ts`) run inside same-origin page
  loads and re-resolve the actor from the session on every call; there is
  no client-supplied role.
- The GitHub webhook route is not user-facing: it requires a
  `WIKIHUB_WEBHOOK_SECRET` (503 when unconfigured) and a timing-safe
  `x-hub-signature-256` HMAC of the raw body
  (`apps/web/test/webhook.test.ts`).

## Role checks on every write route

Each write entry point below has a test proving a Reader is refused with
403 (and, where noted, that anonymous callers are refused too):

| Write path | Entry point | Reader-refusal test |
| --- | --- | --- |
| Save page (route) | `apps/web/src/app/api/pages/route.ts` | `apps/web/test/write-route.test.ts` |
| Save page (action) | `performSave` in `apps/web/src/lib/actions.ts` | `apps/web/test/actions.test.ts` |
| Create page | `performCreate` in `apps/web/src/lib/actions.ts` | `apps/web/test/actions.test.ts` |
| Move / rename (preview) | `performMovePreview` in `apps/web/src/lib/pageActions.ts` | `apps/web/test/page-actions.test.ts` |
| Move / rename | `performMove` in `apps/web/src/lib/pageActions.ts` | `apps/web/test/page-actions.test.ts` |
| Delete page | `performDelete` in `apps/web/src/lib/pageActions.ts` | `apps/web/test/page-actions.test.ts` |
| Reorder siblings | `performReorder` in `apps/web/src/lib/pageActions.ts` | `apps/web/test/page-actions.test.ts` |
| Attachment upload | `performAttachmentUpload` in `apps/web/src/lib/upload.ts` | `apps/web/test/attachments.test.ts` |

Role resolution itself is covered by `apps/web/test/actions.test.ts`
(group -> role table, dev bypass refused in production, unknown groups
fall back to Reader).

## Secrets

`pnpm infra-check` scans the workflow, Bicep, Dockerfile and runbook files
for key blocks, PATs and client-secret references and fails on any hit.