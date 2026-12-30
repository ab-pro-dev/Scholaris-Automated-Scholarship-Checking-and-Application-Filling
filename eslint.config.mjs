import { defineConfig, globalIgnores } from 'eslint/config';
import { fileURLToPath } from 'node:url';
import js from '@eslint/js';
import next from '@next/eslint-plugin-next';
import react from 'eslint-plugin-react';
import hooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import ts from 'typescript-eslint';

const webRoot = fileURLToPath(new URL('./apps/web/', import.meta.url));

export default defineConfig([
  globalIgnores([
    '**/.next/**', '**/dist/**', '**/build/**', '**/out/**', '**/coverage/**',
    '**/next-env.d.ts', '**/.deadline-test.*/**', '**/playwright-report/**', '**/test-results/**',
  ]),
  js.configs.recommended,
  // Next 15 checks the plugin registry on the config file itself during builds.
  { plugins: { '@next/next': next } },
  {
    files: ['**/*.{cjs,mjs}'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['apps/browser-worker/test/viewer.js'],
    languageOptions: { globals: globals.browser },
  },
  {
    // The storage checks run in the page through Playwright's evaluate().
    files: ['infrastructure/scripts/handoff-sandbox.mjs'],
    languageOptions: { globals: { indexedDB: 'readonly', caches: 'readonly' } },
  },
  {
    files: ['**/*.{ts,tsx,mts,cts}'],
    extends: [ts.configs.recommended],
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', {
        args: 'all', argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_', ignoreRestSiblings: true,
      }],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx,js,jsx}'],
    plugins: { react, 'react-hooks': hooks },
    settings: { react: { version: '19.0' }, next: { rootDir: webRoot } },
    rules: {
      ...react.configs.recommended.rules,
      ...react.configs['jsx-runtime'].rules,
      ...hooks.configs.recommended.rules,
      ...next.configs.recommended.rules,
      ...next.configs['core-web-vitals'].rules,
      'react/prop-types': 'off',
    },
  },
]);
