import { fileURLToPath } from 'node:url'
import { transform } from 'esbuild'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

// Cordis 上游的测试用了 TC39 装饰器，Vite 自带的转译器不处理，先交给 esbuild 降级。
const cordisDecorators: Plugin = {
  name: 'topos:cordis-decorators',
  enforce: 'pre',
  async transform(code, id) {
    if (!id.includes('/vendor/cordis/') || !id.endsWith('.ts')) return
    const result = await transform(code, { loader: 'ts', target: 'es2022', sourcefile: id, sourcemap: true })
    return { code: result.code, map: result.map }
  },
}

export default defineConfig({
  test: {
    projects: [
      {
        plugins: [cordisDecorators],
        // 上游测试有一处按包名 import 自己
        resolve: { alias: { cordis: fileURLToPath(new URL('./vendor/cordis/src/index.ts', import.meta.url)) } },
        test: {
          name: 'cordis',
          root: 'vendor/cordis',
          include: ['tests/**/*.spec.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'markdown-editor',
          root: 'vendor/markdown-editor',
          include: ['src/**/*.test.ts'],
          environment: 'node',
          pool: 'forks',
          setupFiles: ['./vitest.setup.ts'],
        },
      },
      {
        test: {
          name: 'packages',
          include: ['packages/*/src/**/*.test.{ts,tsx}', 'apps/*/src/**/*.test.ts'],
          environment: 'node',
          setupFiles: ['./vitest.setup.ts'],
        },
      },
    ],
  },
})
