import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: '/dungeon-core/',
  build: {
    rolldownOptions: { output: { codeSplitting: { groups: [
      { name: 'three-core', test: /three\.core\.js$/ },
      { name: 'three-webgl', test: /[/\\]three[/\\]/ },
    ] } } },
  },
  test: { include: ['tests/**/*.test.ts'] },
});
