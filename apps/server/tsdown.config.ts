import { defineConfig } from 'tsdown'

// One self-contained ESM file per entry; npm dependencies stay external, workspace code is bundled in.
export default defineConfig({
  entry: { main: 'src/main.ts', index: 'src/index.ts' },
  format: 'esm',
  platform: 'node',
  target: 'node22',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  dts: false,
  noExternal: [/^@topos\//],
  // The Markdown editor's shared code reads Vite's import.meta.env; on the host it is a production build.
  define: { 'import.meta.env.DEV': 'false', 'import.meta.env.VITE_PERF': 'undefined' },
})
