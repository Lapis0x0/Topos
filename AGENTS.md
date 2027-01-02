# Repository Guidelines

Topos is a notes and whiteboard app where every feature is a plugin. Notes are Markdown files, whiteboards are `.yoloboard` files, and the same code runs as an Electron desktop app and as a self-hosted web app.

## Where a rule lives

Nobody rereads prose, and it goes stale without anyone noticing. So put each rule in the first of these that can hold it:

1. **The code's shape**: a type, an interface or a package boundary that makes the mistake impossible.
2. **A check that fails**: a lint rule or a test, whose message says what to do instead.
3. **Clear code**: names and structure that need no explanation.
4. **A comment**, only at the most critical spots, for what the code cannot say and a reader would get wrong: a surprising reason, an outside constraint, a trap. Never restate the code.
5. **This file**, only for what spans the repository and nothing above can hold.

When you catch yourself writing a rule down, or a mistake happens twice, first try to move it up this list. When something higher takes over, delete the lower copy. Fix or delete a stale comment where you find it.

## Working

- Start from the real need, not from the request's wording or an issue's proposed fix. When the motivation, goal or boundary is unclear, discuss it before changing code.
- Fix the root cause with the fewest concepts. No compatibility patches, fallbacks or handling for hypothetical risks.
- Look for an existing service, component or helper first. Extend it when it fits; when it does not, say where its boundary is and build what fits rather than bending it.

## Map

- `packages/core` — the runtime services and the UI framework: addresses, views, actions, the layout tree, plus core's own views.
- `packages/markdown` — `.md` views, the syntax extension point (`ctx.markdown`), and the one shared model per open note (`ctx.markdownFiles`).
- `packages/markdown-obsidian` — Obsidian syntax, built only on that public extension point.
- `packages/whiteboard` — `.yoloboard`: `domain` and `typeset` are pure logic, `ui` and `stores` know the app only as the `BoardHost` interface, `client/platform` implements it.
- `packages/agent` — conversations with the agent CLIs installed on the machine, moved over from YOLO: `host` runs the CLIs, `components` is the chat, which knows the app only as the `App` interface (`platform/app.ts`), `client` implements it.
- `packages/writing` — writing with a model inside the editor: tab completion, actions on a selection, Quick Ask. It reaches every editor as a syntax of `ctx.markdown`.
- `packages/models` — the person's model providers and `ctx.models`, one request without tools, on the host and the client; `host` asks through `pi-ai` and alone holds the keys.
- `packages/ui` — design tokens and shared controls. A library, not a plugin.
- `apps/client`, `apps/server`, `apps/desktop` — entry points that compose the plugins.
- `vendor/` — source copies of Cordis and the Markdown editor. Record every local change in the copy's README and keep its upstream tests passing.

## Architecture

- **Host and client.** The host (Node) owns files and processes; the client (a browser page) owns the UI and reaches the host only by typed RPC over one WebSocket. The desktop window works the same way and has no Node access.
- **Plugins** are Cordis plugins that share capabilities as services on `ctx`, never by importing each other's internals. Everything a plugin registers must go when it unloads.
- **Everything shown has an address**: a vault path, or `topos:<type>/…` for what is not a file. What can be linked or stepped back to belongs in the address; what only restores a view, such as scroll, belongs in its view state.
- **Four extension points, no slots**: address providers (with decorations), views, actions, and the layout tree. The framework draws rows, references, headers, menus and the palette from them; do not build those by hand. If something fits none of the four, question the model before adding a seat.
- **Files are the source of truth.** All access goes through `ctx.fs`. A file opened and saved without an edit is written back byte for byte, and unknown fields survive.

## Rules tools do not catch

- The host asks the internet through `ctx.net.fetch`, which goes by the person's proxy; Node's own `fetch` does not.
- User-visible text goes through `ctx.i18n`, in English and Chinese, resolved when shown.
- Direct manipulation has no transition, and keyboard-driven or very frequent surfaces do not animate. Everything else uses the motion tokens and `motion.ts`.
- A whiteboard is drawn by three layers (overview canvas, GPU, DOM) that hand things to each other. Define a size, color or timing once and read it in all three; check a visual change at each zoom level, in motion and at rest.
- Commit messages: a Conventional Commits prefix, then Chinese in written, technical register. The subject names the change with a verb (支持、新增、移除、重构、改用) and says where or when it applies, so that it can be understood without the diff; a fix reads 修复……的问题. Use technical terms rather than telling what the user sees happen, and avoid 不再…、能够…、一…就…. Put the cause and the approach in the body when they are not obvious.
  - `选中卡片后马上按回车打字，不再丢掉最先的几个字` → `fix(whiteboard): 修复按回车进入卡片编辑时，首批输入字符丢失的问题`
  - `缩小后的白板也画出卡片里的公式` → `feat(whiteboard): 白板缩小至概览层级时，支持渲染卡片中的公式`
  - `卡片刚移动时它的笔记被改名，两处改动都保留` → `fix(whiteboard): 修复移动卡片与笔记改名并发时，文件引用被旧路径覆盖的问题`

## Commands and verification

`pnpm dev` runs from source at `http://localhost:5173/?token=dev`. Other scripts are in `package.json`; the tools in `scripts/` explain themselves at the top of each file.

- Before every commit: `pnpm lint`, `pnpm typecheck`, `pnpm test`. Commit each verified step; do not let unverified work pile up.
- What a user can see or do: add a scenario, then `pnpm build` and run only the scenarios the change touches (`pnpm test:e2e <file> -g <name>`). **End-to-end tests run the build output**, so without a build they test the old code.
- Never run a whole end-to-end suite on the user's computer. GitHub runs all of them, in every browser and the desktop app, on each push to `main`: watch that run and fix what fails.
- Tag a scenario `@smoke` when the desktop app needs it too. It follows the system language there, so do not search for English text.
- How it looks: `scripts/inspect.mjs` screenshots the built app. Look at both color schemes.
- "It is slow" or "it looks wrong here": start with `scripts/devtools.mjs`, which looks into the running Topos.app. Stay in the background and do not take the focus unless the check needs it. For performance, measure, change one thing, and measure again.
- `pnpm app:publish` hands a build to the Topos.app used every day, which switches to it while running. Publish only what is verified.
- Test at the lowest layer that proves the behavior. Every plugin has a load/unload test (`@topos/core/testing`).
