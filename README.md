# Topos

A notes and whiteboard app where everything is a plugin. Notes are plain Markdown files in a folder; the same code runs as a desktop app and as a web app you host yourself.

Topos 是一个笔记与白板应用：笔记就是文件夹里的 Markdown 文件，所有功能都是插件，桌面版和自部署的 Web 版是同一套代码。

> Early development. Formats and APIs will change.

## Run it

Requires Node 22.12 or later and pnpm.

```sh
pnpm install
pnpm build
pnpm start -- --vault ~/Notes          # web: prints the URL to open, with its access token
pnpm --filter @topos/desktop start -- --vault ~/Notes   # desktop
```

For development, `pnpm dev` starts the host and Vite, then open `http://localhost:5173/?token=dev`.

### Self-hosting

`apps/server` serves one person's vault. Bind it to `127.0.0.1` (the default) and put it behind a reverse proxy with HTTPS, or pass `--host 0.0.0.0` on a trusted network. Set the access token with `--token` or `TOPOS_TOKEN`; without one, a random token is printed at start.

The keys of model providers stay on the server, in files only its user may read: under `~/.config/topos` on Linux, or in the folder given with `--data` or `TOPOS_DATA`. In a container, mount that folder too, apart from the vault.

Requests to model providers go by the system's proxy in the desktop app. On a server they go by the one in `HTTPS_PROXY`, `HTTP_PROXY` or `ALL_PROXY`, except to what `NO_PROXY` lists. This computer and the local network are always reached directly.

## How it is built

- **Host and client.** A Node host owns the files; the browser client owns the UI and talks to the host over one WebSocket. The desktop app is the same host running locally with an Electron window on top.
- **Plugins.** Every feature is a [Cordis](https://github.com/cordiverse/cordis) plugin that provides or uses services (`ctx.fs`, `ctx.views`, `ctx.markdown`, …). Unloading a plugin undoes everything it registered.
- **Markdown.** The editor is based on [OpenMarkdown editor](https://github.com/OpenMarkdown-dev/OpenMarkdown-editor): it edits the source itself, so a file opened and saved without changes stays byte for byte the same. Obsidian syntax such as `[[wikilinks]]` comes from plugins that use the editor's public syntax extension point.

See [AGENTS.md](AGENTS.md) for the repository layout and the rules for changing it.

## License

[MIT](LICENSE). Vendored code keeps its own license and attribution: [Cordis](vendor/cordis/LICENSE), [OpenMarkdown editor](vendor/markdown-editor/LICENSE).
