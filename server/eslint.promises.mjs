import tseslint from 'typescript-eslint';

/**
 * One type-aware rule, kept apart from the main lint on purpose.
 *
 * `eslint.config.mjs` is deliberately non-type-checked: fast, and quiet about
 * the `any` on `@Req() req: any`. The cost of that choice is that a whole class
 * of defect was invisible — a promise nobody waits for. That is not a style
 * question here. `void this.tick()` in the scheduler discarded a rejected
 * promise, a pool timeout became an unhandled rejection, and the unhandled
 * rejection killed the API process. Nothing in the repository could have caught
 * it, because nothing was looking.
 *
 * Type information is what makes the rule possible, so it gets its own config
 * and its own script — `npm run lint:promises`, about nine seconds. Unused
 * disable directives are off because the directives in the tree refer to rules
 * this config does not enable, and they are not what this run is about.
 */
export default tseslint.config({
  files: ['src/**/*.ts'],
  ignores: ['**/*.spec.ts', '**/*.e2e-spec.ts'],
  plugins: { '@typescript-eslint': tseslint.plugin },
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
  },
  linterOptions: { reportUnusedDisableDirectives: 'off' },
  rules: { '@typescript-eslint/no-floating-promises': 'error' },
});
