<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## User script runtime security exception

PineTS (pinned 0.13.1) is the authorized native Pine runtime for this personal project. Its verified native-Pine compiler emits generated JavaScript and uses `Function` internally; only native `//@version=5` / `//@version=6` source may reach this path. Keep PineTS execution inside the disposable, hard-time-limited Web Worker and configure PineTS loop/deadline limits. Never enable PineTS `trustedJavaScript`, accept callbacks/markerless JavaScript, or run user scripts on the UI/main thread. Do not remove the Worker timeout.
