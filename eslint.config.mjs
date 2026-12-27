import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['private/**', 'node_modules/**', 'dist/**', 'coverage/**'] },
  js.configs.recommended,
  {
    files: ['**/*.{js,mjs}'],
    languageOptions: { ecmaVersion: 2024, globals: globals.node },
    rules: {
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-var': 'error',
      'no-eval': 'error',
      'no-throw-literal': 'error',
      'no-unreachable-loop': 'error',
      'no-duplicate-imports': 'error',
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['public/**/*.mjs', 'app.js'],
    languageOptions: {
      globals: {
        ...Object.fromEntries(Object.keys(globals.node).map((key) => [key, 'off'])),
        ...globals.browser,
        AMap: 'readonly',
        SpotKit: 'readonly',
      },
    },
  },
  { files: ['app.js', 'core.js'], languageOptions: { sourceType: 'script' } },
];
