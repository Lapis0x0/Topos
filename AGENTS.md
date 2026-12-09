# Repository Guidelines

Topos is a notes and whiteboard app where every feature is a plugin. Notes are plain Markdown files, whiteboards are `.yoloboard` files, and the same code runs as an Electron desktop app and as a self-hosted web app.

## Commands

Verify what you touched: type-check and the tests of the packages you changed; run the end-to-end suite for anything a user can see.

- `pnpm dev` — the host (from source, restarted on change) plus Vite's dev server; open `http://localhost:5173/?token=dev`. The vault is `./dev-vault` unless `TOPOS_VAULT` says otherwise.
- `pnpm build` — build the web client, the server and the desktop app.
- `pnpm start -- --vault <dir>` — run the built server; `pnpm --filter @topos/desktop start -- --vault <dir>` runs the built desktop app.
- `pnpm typecheck` / `pnpm lint` / `pnpm lint:fix`
- `pnpm test` — every Vitest suite: the vendored packages' upstream tests, unit tests and host/client integration tests.
- `pnpm test:e2e` — Playwright against the built client in Chromium (`pnpm build` first). `pnpm test:e2e:electron` runs the `@smoke` scenarios against the desktop app; `pnpm test:e2e:cross` runs everything in WebKit and Firefox.

## Architecture

- **Host and client.** The host is a Node process that owns everything only Node can do (the file system, child processes). The client is a browser page that owns the whole UI and reaches the host only through typed RPC over one WebSocket (`/rpc`, token in the query). The desktop app starts the same host in an Electron utility process and points a window at it; the window has no Node access. Never give the client a second way to reach the host.
- **Plugins.** Everything is a [Cordis](vendor/cordis/README.md) plugin. A capability is a service on `ctx` (`ctx.fs`, `ctx.views`, `ctx.markdown`, …); plugins declare the services they use with `inject` and never import each other's implementations. Each app composes its plugins in its entry file (`apps/client/src/main.ts`, `packages/core/src/host/index.ts`).
- **Registrations are effects.** Every `register…`/`define…`/`expose…`/`subscribe…` method returns a disposer and runs inside `this.ctx.effect(...)`, so unloading a plugin removes everything it added. Registries implement `[inspectRegistrations]` so tests can prove it (`@topos/core/testing`).
- **Views render in their plugin's context.** `ctx.views` is keyed by extension and display mode (`page`, `card`); any plugin may add a view for any file type. A registry that keeps a context for later stores `callerContext(this.ctx)`, never `this.ctx` itself.
- **Files are the source of truth.** All file access goes through `ctx.fs` (`FileSystem` in `@topos/core/shared`): the host's `NodeFileSystem` and the client's `RemoteFileSystem` implement the same definition, and both sides learn about changes from the `fs/changed` event. Markdown is read and written with `openMarkdownFile` / `saveMarkdownFile` so an unedited file is written back byte for byte.
- **Packages.** `packages/core` (runtime services, workspace, file tree), `packages/markdown` (the `.md` view and the `ctx.markdown` syntax extension point), `packages/markdown-obsidian` (Obsidian syntax, using only the public extension point), `apps/client`, `apps/server`, `apps/desktop`. A package is a release unit and may contain several plugins.

## Rules

- Only the host imports `node:*` or Node-only dependencies. Client code must run in a plain browser.
- Every user-visible string goes through `ctx.i18n` (`define` + `t`, locale resolved at call time). Ship English and Chinese.
- CSS classes use the `topos-` prefix; colors and fonts come from the `--topos-*` tokens in `packages/core/src/client/styles.css`.
- Every `eslint-disable` states its reason after `--`.
- Errors that cross RPC are `ToposError` with a code; callers branch on the code, never the message.
- Paths are vault paths (POSIX, relative, normalized by `normalizeVaultPath`); `.`-prefixed directories (`.topos/`, `.git/`) are hidden from listings and the watcher.

## Vendored code

`vendor/cordis` (Cordis core) and `vendor/markdown-editor` (OpenMarkdown editor, renamed) are source copies. Each README lists the upstream commit and every local modification; add an entry whenever you change vendored code, and keep their upstream tests passing. The editor's CodeMirror versions are pinned through `overrides` in `pnpm-workspace.yaml`; there must be exactly one copy of `@codemirror/state`.

## Tests

- New behavior comes with tests at the lowest layer that can prove it: unit tests for pure logic, the in-memory `MemoryFileSystem` for client plugins, a real host and WebSocket for anything crossing RPC, and an end-to-end scenario for what a user does.
- Every plugin gets a lifecycle test: load it, unload it, and compare `registrationSnapshot` before and after.
- End-to-end scenarios run in Chromium; tag a scenario `@smoke` when it also covers something only the desktop app does (startup, token hand-off, restart).
