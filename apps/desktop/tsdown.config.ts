import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: { main: 'src/main.ts', preload: 'src/preload.ts' },
  format: 'cjs',
  platform: 'node',
  target: 'node22',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  dts: false,
  external: ['electron'],
})
