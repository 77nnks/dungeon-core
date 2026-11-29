import { defineConfig } from '@playwright/test';

const local = 'http://127.0.0.1:4173/dungeon-core/';
const deployed = process.env.DUNGEON_PREVIEW_URL;
const hardware = process.env.DUNGEON_HARDWARE === '1';
const softwareCI = Boolean(process.env.CI && !deployed && !hardware);

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.e2e.ts',
  workers: 1,
  timeout: softwareCI ? 220_000 : 165_000,
  expect: { timeout: 7000 },
  reporter: 'list',
  use: {
    baseURL: deployed ?? local,
    browserName: 'chromium',
    channel: hardware ? 'chrome' : undefined,
    viewport: softwareCI ? { width: 1280, height: 720 } : { width: 1440, height: 900 },
    launchOptions: {
      args: hardware ? ['--enable-gpu'] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: deployed ? undefined : {
    command: 'npm run preview -- --host 127.0.0.1 --strictPort',
    url: local,
    reuseExistingServer: !process.env.CI,
  },
});
