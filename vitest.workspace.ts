import { defineWorkspace } from 'vitest/config';

export default defineWorkspace([
  {
    test: {
      name: 'node',
      include: ['tests/**/*.test.ts'],
      exclude: ['tests/ui/**'],
      environment: 'node',
      pool: 'forks',
      poolOptions: { forks: { singleFork: true } },
      testTimeout: 30000,
      hookTimeout: 30000
    }
  },
  {
    test: {
      name: 'ui',
      include: ['tests/ui/**/*.test.tsx'],
      environment: 'jsdom',
      globals: true,
      testTimeout: 20000
    },
    esbuild: { jsx: 'automatic' }
  }
]);
