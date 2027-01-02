// Style rules that keep every stylesheet on the shared design tokens and keep
// class names stable for user CSS snippets (architecture §16).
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
    'declaration-property-value-disallowed-list': [
      { 'z-index': ['/^\\d{3,}$/'] },
      { message: 'Show it with useLayer or enterTopLayer from @topos/ui: no z-index is above an open dialog.' },
    ],
  },
  overrides: [
    {
      files: ['packages/ui/src/tokens.css'],
      rules: { 'color-no-hex': null, 'function-disallowed-list': null },
    },
  ],
}
