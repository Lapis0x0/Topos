# Repository Guidelines

Topos is a notes and whiteboard app where every feature is a plugin. Notes are plain Markdown files, whiteboards are `.yoloboard` files, and the same code runs as an Electron desktop app and as a self-hosted web app.

## Principles

- Think from first principles. Do not assume the request already says what is wanted or how to get there; start from the original need and the problem. When the motivation, goal or boundary is unclear, stop and discuss it before changing code.
- For an issue or PR, first reconstruct the real problem, its product value and how the system should behave; the reporter's symptom, request or proposed fix is not the boundary of the problem.
- Take the long view, with the whole product as the boundary rather than one scenario. Among correct solutions, choose the one that fixes the root cause with the fewest concepts and the most natural ownership; every added piece of complexity must be paid for by real value. When a clearly simpler correct path exists, converge on it.
- Be restrained: implement only the logic the real problem needs, and add no complexity for hypothetical risks.
- Before adding anything, find and understand the existing components, services and abstractions. Extend or reuse them when they fit naturally; do not create overlapping components, helpers, sources of state or parallel implementations. Do not bend an existing mechanism's responsibility, widen coupling or carry a wrong abstraction forward to reuse it; when it does not fit, state where its boundary is and build what fits.
- Make the smallest change that is right in the long run: no compatibility patches, fallbacks or degraded modes, no guessing at product intent, no over-design. Check that tests prove the right behavior and that no shared path changed by accident.

## Commands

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
- **Everything has an address.** A file is its vault path (`学习/间隔重复.md`), a place inside it follows `#` and is read by the file's type alone (Markdown: `…#标题`, `…#^块`; the core keeps it as an opaque `fragment`), a folder is its path with a trailing slash (`/` is the root), anything else `topos:<type>/<path>?<params>` (`parseAddress` in `@topos/core/shared`). What can be shared, linked or stepped back to goes in the address (the note, a search query); what only puts one view back as it was (scroll, selection, folding) goes in its view state. A view changes its own address in place with `setAddress`; a one-off request such as a line to scroll to is a `reveal`, which each view reads as it knows how. `ctx.addresses` maps each kind of address to the one plugin that describes it (icon, title, location, meta, preview); file-type plugins add their icon and costly details with `registerFileType`, and `ctx.decorations` lets any plugin add marks to any address. Rows and inline references are drawn by the framework from these (`AddressRow`, `AddressRef`), never by plugins.
- **Views render in their plugin's context.** `ctx.views` registers views by address pattern (`{ file: ['md'] }`, `{ folder: true }`, `{ topos: 'search' }`, `{ topos: 'settings', path: 'markdown' }`, any of them with an optional cheap `test` for what the rest cannot say, such as `.excalidraw.md`) and scale (`page` for a tab, `card` for something embedded); any plugin may add a view for any address. A dedicated view beats a `fallback` one, a narrower pattern a wider one, and the person's "open with" choice (vault config `views`) beats both; with no view the framework shows a placeholder page. A registry that keeps a context for later stores `callerContext(this.ctx)`, never `this.ctx` itself.
- **The layout is a tree of addresses.** `ctx.workspace` holds the stage and the left, right and bottom docks, each a tree of splits whose leaves are stacks of tabs; every tab shows one address, and every change is a pure function in `packages/core/src/client/layout/tree.ts`. `open(address)` navigates the current tab (the stage tab focused last) and keeps history; `{ newTab: true }` opens beside it. A `topos:` address whose provider declares `subject` (the patterns it can be about) follows the current tab while it has no `of` and the tab matches; pinning writes `of`. A provider lists the other parameters that hold addresses in `addressParams` (`'path'` for its path), and renames follow them. A tab's view is mounted the first time the tab is shown and stays mounted while the tab is open; components read the layout through `useSelector` with a narrow selector, never all of it, so a change re-renders only what it touches. The framework draws each page's header; a view adds a toolbar or footer with `PageToolbar`/`PageFooter` and reports empty, loading or error states with `PageStatus`.
- **Everything the person can do is an action.** `ctx.actions` registers each once (title, icon, group, hotkey, the address patterns it acts on, whether it takes several targets, an optional `drop`, `available`, `run`); the framework shows it in the palette, in context menus (`ctx.actions.showMenu`), as a page-header button (`header: true`) and at the drop point when its targets are dragged onto an address it accepts (`addressDragProps`, `useAddressDrop`). Never build a menu or a palette entry by hand. An action acts on what has the focus: the selection a view published with `usePublishedTargets` (level 1), else the page the focus is in (level 2), else the current stage tab (level 3, never for a key without Mod, Ctrl or Alt). Hotkeys reach the window after the focused view, and only if it did not call `preventDefault`; `preempt` actions (the palette, the switcher) come first. Plain keys never fire inside editable elements, F1–F12 excepted. Where two actions with one hotkey could both apply, the one registered first wins; first-party actions must have no such conflicts (`ctx.actions.conflicts()`, tested), and the person's rebindings live in the vault config `hotkeys`.
- **Framework components render in the shell's context; views in their plugin's.** `AddressRow`, `AddressRef`, `Embed` and `PlaceholderPage` read core services from the shell (`FrameworkContext`, `useFramework`), so a plugin needs no extra `inject` to use them. Inside a page or card view, `useCtx()` returns the view's own plugin context: register listeners and effects there, never on the shell's, or they outlive the plugin. Embedding goes through `<Embed>` in React or `ctx.views.embed(el, …)` from DOM code, passing the embed chain on (`useEmbedChain`, `RenderInfo.embedChain`) so the framework can turn a cycle into a reference.
- **Files are the source of truth.** All file access goes through `ctx.fs` (`FileSystem` in `@topos/core/shared`): the host's `NodeFileSystem` and the client's `RemoteFileSystem` implement the same definition, and both sides learn about changes from the `fs/changed` event. Markdown is read and written with `openMarkdownFile` / `saveMarkdownFile` so an unedited file is written back byte for byte.
- **Packages.** `packages/core` (runtime services, the UI framework: addresses, views, the layout tree and the view shell, plus core's own views), `packages/markdown` (the `.md` views, the `ctx.markdown` syntax extension point, and `ctx.markdownFiles`, one shared model per open note: every editor on a note attaches to it, and only the model reads, saves and follows the file), `packages/markdown-obsidian` (Obsidian syntax, using only the public extension point), `packages/ui` (design tokens, cascade layers and shared controls; a library every client plugin may import, not a plugin), `apps/client`, `apps/server`, `apps/desktop`. A package is a release unit and may contain several plugins.

## Rules

- Only the host imports `node:*` or Node-only dependencies. Client code must run in a plain browser.
- Every user-visible string goes through `ctx.i18n` (`define` + `t`, locale resolved at call time). Ship English and Chinese.
- CSS classes use the `topos-` prefix and state goes in `data-` attributes; colors, fonts, sizes, radii, shadows and durations come from the `--topos-*` tokens in `packages/ui/src/tokens.css`. Stylelint (part of `pnpm lint`) rejects literal colors, unprefixed classes and `!important`. Each stylesheet puts its rules in one of the cascade layers declared in `packages/ui/src/styles.css`, except rules for DOM the Markdown editor paints, which stay unlayered (the note at the top of those files says why). The editor and its static renderer take every colour and font from `--ome-*` roles; `packages/markdown/src/client/styles.css` maps each to a `--topos-*` token, on `.ome-root` and `.om-doc`, so notes follow the tokens too.
- Every `eslint-disable` states its reason after `--`.
- Errors that cross RPC are `ToposError` with a code; callers branch on the code, never the message.
- Paths are vault paths (POSIX, relative, normalized by `normalizeVaultPath`); `.`-prefixed directories (`.topos/`, `.git/`) are hidden from listings and the watcher.
- Commit messages use a Conventional Commits prefix with the subject and body in Chinese, in written technical register: state what changed and why in precise terms, and do not carry conversational or visual wording from the discussion into the message. Structure follows the content.

## Verifying a change

Check every change yourself before calling it done, at the level the change reaches:

- **Logic** (pure functions, services, RPC): `pnpm typecheck` and the tests of the packages you touched (`npx vitest run <path>`).
- **Anything a user can see or do**: `pnpm build`, then `pnpm test:e2e`. Add or update a scenario for the behavior.
- **How it looks**: after `pnpm build`, `node scripts/inspect.mjs --vault <dir> open=<file> … ` opens the built app in Chromium, runs the actions, saves a screenshot (`test-results/inspect.png` by default) and prints the page's console. Read the screenshot. Point `--vault` at a scratch copy when the actions edit files. `--scheme dark` renders the dark scheme; check both schemes when a change touches how things look. `--page gallery` screenshots the control gallery (`apps/client/gallery.html`), which shows every control from `@topos/ui` in each of its states; a new control or state goes there too.
- **Startup, the token hand-off, restarts or anything else only the desktop app does**: `pnpm build`, then `pnpm test:e2e:electron`.
- Before committing: `pnpm lint`, `pnpm typecheck`, `pnpm test`. A step of a plan is committed once it is verified; do not let unverified work pile up.

## Known traps

Only what cannot be seen where you would make the change and has already cost time more than once goes here; a trap that the code can state belongs in a comment at that spot instead. Remove an entry when the code no longer has the trap.

- **End-to-end tests run the build output.** Playwright starts `apps/server/dist` and serves `apps/client/dist`; after changing source, run `pnpm build` first or the tests (and `scripts/inspect.mjs`) exercise the old code and fail or pass for the wrong reason.

## Vendored code

`vendor/cordis` (Cordis core) and `vendor/markdown-editor` (OpenMarkdown editor, renamed) are source copies. Each README lists the upstream commit and every local modification; add an entry whenever you change vendored code, and keep their upstream tests passing. The editor's CodeMirror versions are pinned through `overrides` in `pnpm-workspace.yaml`; there must be exactly one copy of `@codemirror/state`.

## Tests

- New behavior comes with tests at the lowest layer that can prove it: unit tests for pure logic, a `// @vitest-environment happy-dom` test for the keyboard and roles of a shared control, the in-memory `MemoryFileSystem` for client plugins, a real host and WebSocket for anything crossing RPC, and an end-to-end scenario for what a user does.
- Every plugin gets a lifecycle test: load it, unload it, and compare `registrationSnapshot` before and after.
- End-to-end scenarios run in Chromium; tag a scenario `@smoke` when it also covers something only the desktop app does (startup, token hand-off, restart).
