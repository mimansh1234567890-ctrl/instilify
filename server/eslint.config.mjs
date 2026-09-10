import js from '@eslint/js';
import tseslint from 'typescript-eslint';

/**
 * Lean, non-type-checked lint for the server.
 *
 * The goal is to catch real mistakes — an unused import, an accidental
 * `debugger`, a `let` that should be `const`, a stray `==` — without the
 * type-aware ruleset, which is slow and would flood the output with the
 * deliberate `any` on `@Req() req: any`. That `any` is a choice, not a bug, so
 * `no-explicit-any` is off; genuine dead code and footguns stay on.
 */
export default tseslint.config(
  {
    ignores: ['dist/**', 'node_modules/**', 'prisma/**', 'coverage/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { process: 'readonly', console: 'readonly', Buffer: 'readonly', __dirname: 'readonly' },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true }],
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      'no-debugger': 'error',
      'prefer-const': 'error',
      'eqeqeq': ['error', 'smart'],
      'no-var': 'error',
    },
  },
  {
    /**
     * Tests lean on jest globals and intentionally loose typing.
     *
     * A `.spec.ts` glob does not match `foo.e2e-spec.ts` — there is a hyphen
     * before "spec", not a dot — so none of this had ever applied to the fifty
     * e2e suites. They were also outside the `lint` script's `src/**` glob, so
     * nothing was checking them at all.
     */
    files: ['**/__tests__/**', '**/*.spec.ts', 'test/**'],
    languageOptions: {
      globals: { jest: 'readonly', describe: 'readonly', it: 'readonly', expect: 'readonly', beforeAll: 'readonly', afterAll: 'readonly', beforeEach: 'readonly', afterEach: 'readonly' },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': 'off',
      /*
       * `import request = require('supertest')` is the correct form here:
       * `esModuleInterop` is off, so a default import would type-check on
       * `allowSyntheticDefaultImports` and then be undefined at runtime.
       */
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
);
