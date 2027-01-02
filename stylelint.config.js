// Style rules that keep every stylesheet on the shared design tokens and keep
// class names stable for user CSS snippets (architecture §16).
const layers = { 'z-index': ['/^\\d{3,}$/'] }
const message = (property) =>
  property === 'z-index'
    ? 'Show it with useLayer or enterTopLayer from @topos/ui: no z-index is above an open dialog.'
    : '--topos-bg-side is only for what goes around a page. Use --topos-fill for what is set into it, --topos-bg for what stands out.'

export default {
  ignoreFiles: ['**/node_modules/**', '**/dist/**', 'vendor/**', 'docs/**', 'test-results/**', 'playwright-report/**'],
  rules: {
    // Colors come only from the --topos-* tokens in packages/ui/src/tokens.css.
    'color-no-hex': true,
    'color-named': 'never',
    'function-disallowed-list': ['rgb', 'rgba', 'hsl', 'hsla', 'hwb', 'lab', 'lch', 'oklab', 'oklch'],
    // Our classes carry the topos- prefix; the editor's (ome-, om-) and CodeMirror's (cm-) may be targeted.
    'selector-class-pattern': ['^(topos|ome|om|cm)-[a-zA-Z0-9-]+$', { resolveNestedSelectors: true }],
    // A user snippet must be able to win without !important, so no stylesheet uses it either.
    'declaration-no-important': true,
    // A z-index orders the parts of one view. What opens over the page is in the browser's top layer instead.
    // A page is one sheet, so the surface of docks and sidebars does not turn up inside it.
    'declaration-property-value-disallowed-list': [{ ...layers, '/.*/': ['/--topos-bg-side/'] }, { message }],
  },
  overrides: [
    {
      // what goes around a page, and the board
      files: [
        'packages/core/src/client/styles.css',
        'packages/agent/src/styles/sidebar.css',
        'packages/whiteboard/**/*.css',
        'apps/client/src/launcher/launcher.css',
        'apps/client/src/gallery.css',
      ],
      rules: { 'declaration-property-value-disallowed-list': [layers, { message }] },
    },
    {
      files: ['packages/ui/src/tokens.css'],
      rules: { 'color-no-hex': null, 'function-disallowed-list': null },
    },
  ],
}
