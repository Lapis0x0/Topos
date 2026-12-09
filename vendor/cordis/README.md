# @topos/cordis

Topos 的插件运行时：上游 [cordiverse/cordis](https://github.com/cordiverse/cordis) 的 `packages/core` 源码副本，MIT 许可（见 [LICENSE](LICENSE)）。

只 vendor 了 core。Topos 用代码里的入口清单组装插件，不需要上游的 spec / group / include 配置加载层。

## 基线

| 目录 | 上游路径 | 版本 | 上游提交 |
|---|---|---|---|
| `src/`、`tests/` | `packages/core/src`、`packages/core/tests` | v4.0.0-rc.15 | `09f7b8f`（tag `v4.0.0-rc.15`） |

## 本地修改

每一处与上游的差异都记在这里，同步上游后逐条重新应用或撤销。

- **B1 · 包清单**：包名改为 `@topos/cordis`，`exports` 直接指向 `src/index.ts`，由使用方的构建工具编译 TypeScript。
- **B2 · tsconfig**：继承仓库根的 `tsconfig.base.json`，沿用上游放宽的 `noImplicitAny: false` 和 `strictFunctionTypes: false`。删除了上游 `tests/tsconfig.json`，测试由仓库根的 Vitest 配置运行（上游测试用到的 TC39 装饰器由一个 esbuild 转换插件处理）。`paths` 把测试里的 `cordis` 映射到 `src/index.ts`。`tsconfig.build.json` 生成 `lib/` 下的类型声明，安装依赖时由根目录的 `prepare` 脚本运行，使用方从这些声明拿类型、从 `src/` 拿源码。

源码本身目前没有改动。

## 与 dsh 补丁的对照

DeepSeek Harness 在 rc.12 上打过补丁。对照结果（2026-12-09）：

- U3（cordis#280）、U4（cordis#242、cordis#396）：已包含在 rc.15。
- P2（fiber 生命周期加固）：rc.15 已有 #353（等待进行中的 effect 拆除）、#414（用 SuppressedError 排空 disposer）、#421（setup 期间触发卸载的 effect 会被等待），以及 `assertRunning()` 拒绝在非运行状态创建 effect。P2 中「子 fiber 在发布通知前注册」这一部分没有逐条验证，遇到相关问题时优先查这里。
- U1、U2、P1、P4–P18：属于 loader、include、hmr、http、fetch-file，Topos 没有 vendor 这些包，不适用。
