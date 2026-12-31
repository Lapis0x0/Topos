import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import comments from '@eslint-community/eslint-plugin-eslint-comments/configs'
import globals from 'globals'

const node = {
  group: ['node:*', '**/host/**', '@topos/*/host'],
  message: 'Only the host runs in Node; the client reaches it through ctx.fs and ctx.remote.',
}
const app = {
  group: ['@topos/core', '@topos/core/*', '**/client/**'],
  message: 'The board reaches Topos only through BoardHost (platform/types.ts).',
}
const outer = { group: ['**/ui/**', '**/stores/**', '**/platform/**'], message: 'domain/ is pure logic and depends on nothing outside it.' }
const restrict = (...patterns) => ({ 'no-restricted-imports': ['error', { patterns }] })

export default tseslint.config(
  { ignores: ['**/dist/**', '**/lib/**', 'vendor/**', 'docs/plans/**', 'test-results/**', 'playwright-report/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  comments.recommended,
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    plugins: { 'react-hooks': reactHooks },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // every eslint-disable must say why
      '@eslint-community/eslint-comments/require-description': ['error', { ignore: [] }],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', destructuredArrayIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
    },
  },
  {
    files: ['apps/client/src/**', 'packages/*/src/**'],
    ignores: ['**/src/host/**', '**/src/testing/**', '**/*.test.*'],
    rules: restrict(node),
  },
  {
    files: ['packages/whiteboard/src/{typeset,ui,stores,pdf,math}/**'],
    ignores: ['**/*.test.*'],
    rules: restrict(node, app),
  },
  {
    files: ['packages/whiteboard/src/domain/**'],
    ignores: ['**/*.test.*'],
    rules: restrict(node, app, outer),
  },
  {
    // Moved over from YOLO as they were. These rules are about what React Compiler can compile, which this app does not use.
    files: ['packages/agent/src/components/**'],
    rules: {
      'react-hooks/immutability': 'off',
      'react-hooks/preserve-manual-memoization': 'off',
      'react-hooks/purity': 'off',
      'react-hooks/refs': 'off',
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/static-components': 'off',
    },
  },
  {
    // Playwright fixtures receive a function named `use`, which is not React's hook
    files: ['e2e/**'],
    rules: { 'react-hooks/rules-of-hooks': 'off' },
  },
)
