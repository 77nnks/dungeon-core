import { expect, test } from '@playwright/test';
import type { Page, TestInfo } from '@playwright/test';
import { Vector3 } from 'three';
import { BUILDINGS, RULES } from '../src/config';
import { DEFAULT_SETTINGS, STORAGE_KEYS } from '../src/game/storage';
import { startingCamera } from '../src/render/camera';
import { CORE_POINT, FIRST_GOLD, cellAt, pointAt } from '../src/world/map';
import { finalCheckpoint } from './support/campaign';

test.beforeEach(async ({ page }) => {
  if (process.env.CI && !process.env.DUNGEON_PREVIEW_URL) {
    // The GitHub-hosted browser draws with SwiftShader. Exercise gameplay without postprocessing.
    await page.addInitScript(({ key, settings }) => {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify({ version: 1, data: settings }));
    }, { key: STORAGE_KEYS.settings, settings: { ...DEFAULT_SETTINGS, quality: 'low' } });
  }
});

const gameTitle = (page: Page) => page.getByRole('heading', { name: /DUNGEON\s*CORE/ });
const newGame = (page: Page) => page.getByRole('button', { name: /ニューゲーム/ });
const confirmNew = (page: Page) => page.getByRole('button', { name: 'ダンジョンへ' });
const waveButton = (page: Page) => page.getByRole('button', { name: 'ウェーブ開始' });
const speedButton = (page: Page) => page.locator('button[data-action="speed"]');

async function enter(page: Page, seed = '817') {
  await expect(gameTitle(page)).toBeVisible();
  await newGame(page).click();
  await page.getByLabel('マップシード').fill(seed);
  await confirmNew(page).click();
  await expect(page.locator('#wave-name')).toHaveText('最初の侵入者');
}

async function speedUp(page: Page) {
  await expect(speedButton(page)).toHaveText('1×');
  await speedButton(page).click();
  await speedButton(page).click();
  await expect(speedButton(page)).toHaveText('3×');
}

function screenPoint(page: Page, x: number, y: number, z: number) {
  const viewport = page.viewportSize()!;
  const camera = startingCamera(viewport.width / viewport.height);
  const ndc = new Vector3(x, y, z).project(camera);
  return { x: (ndc.x + 1) * viewport.width / 2, y: (1 - ndc.y) * viewport.height / 2 };
}

async function tile(page: Page, x: number, z: number, raised = false) {
  const desired = String(cellAt(x, z));
  const canvas = page.locator('#dungeon');
  const heights = raised ? [0.96, 0.84, 1.16, 0.65, 1.32] : [0.048, 0.20, 0.36];
  for (const y of heights) {
    const target = screenPoint(page, x, y, z);
    await page.mouse.move(target.x, target.y);
    try {
      await expect(canvas).toHaveAttribute('data-cell', desired, { timeout: 900 });
    } catch {
      continue;
    }
    await page.mouse.click(target.x, target.y);
    return;
  }
  throw new Error('Could not point at dungeon tile ' + x + ',' + z + '. Hovered: ' + await canvas.getAttribute('data-cell'));
}

async function screenshot(page: Page, info: TestInfo, name: string) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  const path = info.outputPath(name + '.jpg');
  await page.screenshot({ path, type: 'jpeg', quality: 90, animations: 'disabled' });
  await info.attach(name, { path, contentType: 'image/jpeg' });
}

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('response', response => {
    if (response.status() >= 400 && response.url().includes('/dungeon-core/')) {
      errors.push(response.status() + ' ' + response.url());
    }
  });
  page.on('requestfailed', request => {
    const reason = request.failure()?.errorText;
    if (reason !== 'net::ERR_ABORTED') errors.push(reason + ' ' + request.url());
  });
  return errors;
}

test('@public タイトルから採掘、建設、召喚、戦闘、セーブ再開まで進む', async ({ page }, info) => {
  const errors = watchErrors(page);
  const document = await page.goto('./', { waitUntil: 'networkidle' });
  expect(document?.ok()).toBe(true);
  await expect(gameTitle(page)).toBeVisible();
  await expect(page.locator('#render-error')).toBeHidden();
  await expect(page.getByRole('button', { name: /つづきから/ })).toBeDisabled();
  await screenshot(page, info, 'title');
  await enter(page);
  await expect(page.locator('#stat-gold')).toHaveText(String(RULES.startingGold));
  await expect(page.locator('#label-ore')).toBeVisible();
  await screenshot(page, info, 'dungeon');

  await page.keyboard.press('1');
  const gold = pointAt(FIRST_GOLD);
  await tile(page, gold.x, gold.z, true);
  await expect(page.locator('#stat-gold')).toHaveText(String(RULES.startingGold + RULES.goldVein));
  await expect(page.locator('#event-list')).toContainText('金鉱脈を採掘');

  await page.keyboard.press('4');
  await tile(page, CORE_POINT.x, CORE_POINT.z);
  await expect(page.locator('#notice')).toContainText('開拓済みの床');
  await tile(page, 10, 13);
  await expect(page.locator('#stat-gold')).toHaveText(String(RULES.startingGold + RULES.goldVein - BUILDINGS.altar.cost));
  await page.keyboard.press('7');
  await tile(page, 12, 11);
  await expect(page.locator('#event-list')).toContainText('魔力砲台を建設');
  await page.keyboard.press('9');
  await page.getByRole('button', { name: /スケルトン/ }).click();
  await page.getByRole('button', { name: /ゴブリン/ }).click();
  await expect(page.locator('#action-tray')).toContainText('魔物 2 / 4');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Space');
  await expect(page.locator('#pause-notice')).toBeVisible();
  await page.keyboard.press('Space');
  await expect(page.locator('#pause-notice')).toBeHidden();
  await speedUp(page);
  await waveButton(page).click();
  await expect(page.locator('#phase-label')).toHaveText('防衛中');
  await expect(page.locator('.impact-number:not([hidden])').first()).toBeVisible({ timeout: 65_000 });
  await screenshot(page, info, 'combat');
  await expect(page.locator('#wave-index')).toHaveText('WAVE 02', { timeout: 75_000 });
  await expect(page.locator('#event-list')).toContainText('第1波を防衛');
  const survivors = await page.evaluate(key => JSON.parse(localStorage.getItem(key)!).data.monsters.length, STORAGE_KEYS.checkpoint);

  const label = page.locator('#label-core');
  const startingPosition = await label.getAttribute('style');
  await page.keyboard.down('KeyD');
  await expect.poll(() => label.getAttribute('style')).not.toBe(startingPosition);
  await page.keyboard.up('KeyD');
  const movedPosition = await label.getAttribute('style');
  await page.keyboard.press('KeyF');
  await expect.poll(() => label.getAttribute('style')).not.toBe(movedPosition);
  await page.keyboard.press('1');
  await expect(page.getByRole('button', { name: '採掘', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.click(720, 460, { button: 'right' });
  await expect(page.getByRole('button', { name: '採掘', exact: true })).toHaveAttribute('aria-pressed', 'false');
  const beforeRotation = await label.getAttribute('style');
  await page.keyboard.down('KeyQ');
  await expect.poll(() => label.getAttribute('style')).not.toBe(beforeRotation);
  await page.keyboard.up('KeyQ');
  await page.mouse.move(720, 570);
  const beforeZoom = await label.getAttribute('style');
  await page.mouse.wheel(0, -280);
  await expect.poll(() => label.getAttribute('style')).not.toBe(beforeZoom);

  await page.setViewportSize({ width: 1152, height: 720 });
  await expect(waveButton(page)).toBeInViewport();
  await expect(page.getByRole('group', { name: 'ダンジョンツール' })).toBeInViewport();
  await page.reload();
  await page.getByRole('button', { name: /つづきから/ }).click();
  await expect(page.locator('#wave-index')).toHaveText('WAVE 02');
  await expect(page.locator('#event-list')).toContainText('準備フェーズの記録を復元');
  await page.keyboard.press('9');
  await expect(page.locator('#action-tray')).toContainText(`魔物 ${survivors} / 4`);
  expect(errors).toEqual([]);
});

test('発展したダンジョンで最後の勇者を撃破し、リザルトを記録する', async ({ page }, info) => {
  const errors = watchErrors(page);
  const checkpoint = finalCheckpoint();
  await page.addInitScript(({ key, data }) => localStorage.setItem(key, JSON.stringify({ version: 1, data })),
    { key: STORAGE_KEYS.checkpoint, data: checkpoint });
  await page.goto('./');
  await page.getByRole('button', { name: /つづきから/ }).click();
  await expect(page.locator('#wave-index')).toHaveText('WAVE 10');
  await expect(page.locator('#wave-roster')).toContainText('勇者');
  await screenshot(page, info, 'developed');
  await speedUp(page);
  await waveButton(page).click();
  await expect(page.getByRole('heading', { name: 'ダンジョン防衛成功' })).toBeVisible({ timeout: 110_000 });
  await expect(page.getByText('最終スコア', { exact: true })).toBeVisible();
  const record = await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), STORAGE_KEYS.archive);
  expect(record.data.last).toMatchObject({ victory: true, wave: 10, seed: 817 });
  expect(record.data.last.defeated).toBeGreaterThan(75);
  expect(errors).toEqual([]);
});

test('コア崩壊後の再挑戦とセーブ上書きの確認', async ({ page }) => {
  await page.goto('./');
  await enter(page);
  await speedUp(page);
  await waveButton(page).click();
  await expect(page.getByRole('heading', { name: 'ダンジョンコア崩壊' })).toBeVisible({ timeout: 100_000 });
  await page.getByRole('button', { name: '同じシードで再スタート' }).click();
  await expect(page.getByText('現在のセーブは上書きされます。', { exact: false })).toBeVisible();
  await expect(page.getByLabel('マップシード')).toHaveValue('817');
  await page.getByRole('button', { name: '戻る', exact: true }).click();
  await page.getByRole('button', { name: '準備から再挑戦' }).click();
  await expect(page.locator('#phase-label')).toHaveText('準備中');
  await expect(page.locator('#stat-core')).toHaveText(String(RULES.coreHp));
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'タイトルへ', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'タイトルへ', exact: true }).click();
  await newGame(page).click();
  await confirmNew(page).click();
  await expect(page.locator('#wave-index')).toHaveText('WAVE 01');
});

test('破損セーブを扱い、タブを離れている間は進行を止める', async ({ page }) => {
  await page.addInitScript(key => localStorage.setItem(key, '{broken'), STORAGE_KEYS.checkpoint);
  await page.goto('./');
  await expect(page.getByText('保存データを読み込めません。', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: /つづきから/ })).toBeDisabled();
  await enter(page);
  await speedUp(page);
  const checkpoint = await page.evaluate(key => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    const { mana, stats } = JSON.parse(localStorage.getItem(key)!).data;
    return { mana: Number(mana), elapsed: Number(stats.elapsed) };
  }, STORAGE_KEYS.checkpoint);
  const mana = String(Math.floor(checkpoint.mana));
  await page.waitForTimeout(1400);
  const hidden = await page.evaluate(key => {
    document.dispatchEvent(new Event('visibilitychange'));
    const { mana, stats } = JSON.parse(localStorage.getItem(key)!).data;
    return { mana: Number(mana), elapsed: Number(stats.elapsed) };
  }, STORAGE_KEYS.checkpoint);
  expect(hidden).toEqual(checkpoint);
  await expect(page.locator('#stat-mana')).toHaveText(mana);
  await page.evaluate(() => {
    Reflect.deleteProperty(document, 'hidden');
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.locator('#stat-mana')).not.toHaveText(mana);
});

test('WebGL 2 が使えないときに復旧案内を表示する', async ({ page }) => {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...options: unknown[]) {
      return type.startsWith('webgl') || type === 'experimental-webgl' ? null : Reflect.apply(getContext, this, [type, ...options]);
    } as typeof getContext;
  });
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'ダンジョンを描画できません' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('WebGL 2');
});
