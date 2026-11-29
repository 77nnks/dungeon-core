import { expect, test } from '@playwright/test';
import type { Page, TestInfo } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { Vector3 } from 'three';
import { BUILDINGS, DIFFICULTIES, RULES } from '../src/config';
import { Simulation, newCheckpoint } from '../src/game/simulation';
import type { Checkpoint } from '../src/game/simulation';
import { DEFAULT_SETTINGS, SAVE_VERSION, STORAGE_KEYS } from '../src/game/storage';
import { startingCamera } from '../src/render/camera';
import { CORE_POINT, FIRST_GOLD, cellAt, isOpen, pointAt } from '../src/world/map';
import { finalCheckpoint } from './support/campaign';
import oldCheckpoint from './fixtures/checkpoint-v1.1.0.json' with { type: 'json' };
import packageInfo from '../package.json' with { type: 'json' };

test.beforeEach(async ({ page }) => {
  if (process.env.CI && !process.env.DUNGEON_PREVIEW_URL) {
    // The GitHub-hosted browser draws with SwiftShader. Exercise gameplay without postprocessing.
    await page.addInitScript(({ key, settings, schema }) => {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify({ version: schema, data: settings }));
    }, { key: STORAGE_KEYS.settings, settings: { ...DEFAULT_SETTINGS, quality: 'low' }, schema: SAVE_VERSION });
  }
});

const gameTitle = (page: Page) => page.getByRole('heading', { name: /DUNGEON\s*CORE/ });
const newGame = (page: Page) => page.getByRole('button', { name: /ニューゲーム/ });
const confirmNew = (page: Page) => page.getByRole('button', { name: 'ダンジョンへ' });
const waveButton = (page: Page) => page.getByRole('button', { name: 'ウェーブ開始' });
const speedButton = (page: Page) => page.locator('button[data-action="speed"]');
const claim = (page: Page) => page.getByRole('button', { name: '報酬を選ぶ' });
const boonChoices = (page: Page) => page.locator('button[data-action="choose-boon"]');

async function storeInitial(page: Page, key: string, data: unknown, schema = SAVE_VERSION) {
  await page.addInitScript(({ key, data, schema }) => {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify({ version: schema, data }));
  }, { key, data, schema });
}

async function readCheckpoint(page: Page): Promise<{ version: number; data: Checkpoint }> {
  return page.evaluate(key => JSON.parse(localStorage.getItem(key)!), STORAGE_KEYS.checkpoint);
}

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

async function aimTile(page: Page, x: number, z: number, raised = false) {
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
    return target;
  }
  throw new Error('Could not point at dungeon tile ' + x + ',' + z + '. Hovered: ' + await canvas.getAttribute('data-cell'));
}

async function tile(page: Page, x: number, z: number, raised = false) {
  const target = await aimTile(page, x, z, raised);
  await page.mouse.click(target.x, target.y);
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
  await expect(page.locator('.title-meta')).toContainText('v' + packageInfo.version);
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
  await expect(page.locator('#label-placement')).toHaveText('召喚室の候補');

  await page.keyboard.press('4');
  await tile(page, CORE_POINT.x, CORE_POINT.z);
  await expect(page.locator('#notice')).toContainText('開拓済みの床');
  await tile(page, 10, 13);
  await expect(page.locator('#stat-gold')).toHaveText(String(RULES.startingGold + RULES.goldVein - BUILDINGS.altar.cost));
  await page.keyboard.press('7');
  const guard = pointAt(newCheckpoint(817).guard);
  await tile(page, guard.x, guard.z);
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
  await expect(waveButton(page)).toBeHidden();
  await claim(page).click();
  await expect(boonChoices(page)).toHaveCount(3);
  const offer = await boonChoices(page).evaluateAll(buttons => buttons.map(button => button.getAttribute('data-value')));
  await screenshot(page, info, 'boons');
  await page.getByRole('button', { name: 'あとで選ぶ' }).click();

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
  const viewport = page.viewportSize()!;
  await page.mouse.click(viewport.width / 2, viewport.height * 0.51, { button: 'right' });
  await expect(page.getByRole('button', { name: '採掘', exact: true })).toHaveAttribute('aria-pressed', 'false');
  const beforeRotation = await label.getAttribute('style');
  await page.keyboard.down('KeyQ');
  await expect.poll(() => label.getAttribute('style')).not.toBe(beforeRotation);
  await page.keyboard.up('KeyQ');
  await page.mouse.move(viewport.width / 2, viewport.height * 0.63);
  const beforeZoom = await label.getAttribute('style');
  await page.mouse.wheel(0, -280);
  await expect.poll(() => label.getAttribute('style')).not.toBe(beforeZoom);

  await page.setViewportSize({ width: 1152, height: 720 });
  await expect(claim(page)).toBeInViewport();
  await expect(page.getByRole('group', { name: 'ダンジョンツール' })).toBeInViewport();
  await page.reload();
  await page.getByRole('button', { name: /つづきから/ }).click();
  await expect(page.locator('#wave-index')).toHaveText('WAVE 02');
  await expect(page.locator('#event-list')).toContainText('準備フェーズの記録を復元');
  await claim(page).click();
  await expect(boonChoices(page)).toHaveCount(3);
  const restored = await boonChoices(page).evaluateAll(buttons => buttons.map(button => button.getAttribute('data-value')));
  expect(restored).toEqual(offer);
  await boonChoices(page).first().click();
  await expect(waveButton(page)).toBeVisible();
  await expect(claim(page)).toBeHidden();
  await page.keyboard.press('9');
  await expect(page.locator('#action-tray')).toContainText(`魔物 ${survivors} / 4`);
  expect(errors).toEqual([]);
});

test('最後の勇者を撃破し、保存した拠点で第11波に挑む', async ({ page }, info) => {
  const errors = watchErrors(page);
  const checkpoint = finalCheckpoint();
  await storeInitial(page, STORAGE_KEYS.checkpoint, checkpoint);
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
  expect(record.data.last).toMatchObject({ victory: true, wave: 10, seed: 817, mode: 'campaign', difficulty: 'normal' });
  expect(record.data.last.defeated).toBeGreaterThan(75);
  await page.reload();
  const continueGame = page.getByRole('button', { name: /つづきから/ });
  await expect(continueGame).toContainText('勇者撃破');
  await continueGame.click();
  await page.getByRole('button', { name: '深層防衛へ進む' }).click();
  await expect(page.locator('#wave-index')).toHaveText('WAVE 11');
  await expect(page.locator('#difficulty-badge')).toContainText('深層防衛');
  const deep = await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), STORAGE_KEYS.checkpoint);
  expect(deep).toMatchObject({ version: SAVE_VERSION, data: { mode: 'endless', wave: 10, pendingBoon: true, seed: 817 } });
  expect(deep.data.buildings).toEqual(checkpoint.buildings.map(building => expect.objectContaining({ kind: building.kind, level: building.level, cell: building.cell })));
  await claim(page).click();
  await boonChoices(page).first().click();
  await waveButton(page).click();
  await expect(page.locator('#phase-label')).toHaveText('防衛中');
  await expect(page.locator('#wave-hint')).toContainText('/ 12 体');
  expect(errors).toEqual([]);
});

test('入門で補助施設とスライムを使い、ミニマップ移動とPNG撮影ができる', async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto('./');
  await newGame(page).click();
  await page.getByRole('radio', { name: '入門' }).check();
  await expect(page.locator('#difficulty-description')).toContainText('資源を多く');
  await page.getByLabel('マップシード').fill('817');
  await confirmNew(page).click();
  await expect(page.locator('#stat-gold')).toHaveText(String(DIFFICULTIES.story.gold));
  await expect(page.locator('#difficulty-badge')).toHaveText('入門');

  await page.keyboard.press('4');
  await tile(page, 10, 13);
  await page.keyboard.press('KeyB');
  await page.getByRole('button', { name: /訓練室/ }).click();
  await tile(page, 11, 13);
  await page.getByRole('button', { name: /回復室/ }).click();
  await tile(page, 13, 14);
  await expect(page.locator('#event-list')).toContainText('回復室を建設');
  await expect(page.locator('#event-list')).toContainText('訓練室を建設');
  await page.keyboard.press('9');
  await page.getByRole('button', { name: /スライム/ }).click();
  await expect(page.locator('#event-list')).toContainText('スライムを召喚');
  await page.keyboard.press('Escape');
  await screenshot(page, info, 'support');

  await page.keyboard.press('KeyM');
  await expect(page.locator('#minimap-navigate')).toBeHidden();
  await page.keyboard.press('KeyM');
  const minimap = page.getByRole('button', { name: 'ミニマップで視点を移動' });
  await expect(minimap).toBeVisible();
  const coreLabel = page.locator('#label-core');
  const initial = await coreLabel.getAttribute('style');
  await minimap.click({ position: { x: 25, y: 9 } });
  await expect.poll(() => coreLabel.getAttribute('style')).not.toBe(initial);
  await page.keyboard.press('KeyF');

  const pending = page.waitForEvent('download');
  await page.keyboard.press('KeyP');
  const screenshotFile = await pending;
  expect(screenshotFile.suggestedFilename()).toBe('dungeon-core-817-wave-1.png');
  const bytes = await readFile((await screenshotFile.path())!);
  expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  const distinct = await page.evaluate(async encoded => {
    const blob = await (await fetch('data:image/png;base64,' + encoded)).blob();
    const img = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 24;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0, 24, 24);
    const pixels = ctx.getImageData(0, 0, 24, 24).data;
    const colors = new Set<string>();
    for (let i = 0; i < pixels.length; i += 4) colors.add(`${pixels[i] >> 4}/${pixels[i + 1] >> 4}/${pixels[i + 2] >> 4}`);
    img.close();
    return colors.size;
  }, bytes.toString('base64'));
  expect(distinct).toBeGreaterThan(6);

  await page.getByRole('button', { name: 'メニュー' }).click();
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await page.getByRole('checkbox', { name: '環境音' }).uncheck();
  const settings = await page.evaluate(key => JSON.parse(localStorage.getItem(key)!).data, STORAGE_KEYS.settings);
  expect(settings.ambience).toBe(false);
  expect(errors).toEqual([]);
});

test('@public シードで通路が変わり、表示された近道を掘って保存できる', async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto('./');
  await enter(page, '1');
  const otherLayout = (await readCheckpoint(page)).data.map.map(isOpen);
  await page.reload();
  await enter(page);
  const starting = new Simulation((await readCheckpoint(page)).data);
  expect(starting.state.map.map(isOpen)).not.toEqual(otherLayout);

  const shortcut = cellAt(9, 8);
  expect(starting.miningShortcuts).toContain(shortcut);
  const original = starting.route.length - 1;
  const gain = starting.miningRouteGain(shortcut);
  await expect(page.locator('#route-length')).toHaveText('経路 ' + original + 'マス');
  await page.keyboard.press('1');
  await expect(page.locator('#legend-shortcut')).toBeVisible();
  const { x, z } = pointAt(shortcut);
  const target = await aimTile(page, x, z, true);
  await expect(page.locator('#tool-feedback')).toHaveText('掘ると侵入経路が ' + gain + ' マス短くなります');
  await screenshot(page, info, 'shortcuts');
  await page.mouse.click(target.x, target.y);
  const shortened = '経路 ' + (original - gain) + 'マス';
  await expect(page.locator('#route-length')).toHaveText(shortened);
  expect((await readCheckpoint(page)).data.map[shortcut]).toBe('floor');
  await page.keyboard.press('5');
  await tile(page, x, z);
  await expect(page.locator('#event-list')).toContainText('スパイクトラップを建設');
  expect((await readCheckpoint(page)).data.buildings).toContainEqual(expect.objectContaining({ cell: shortcut, kind: 'spike' }));
  await expect(page.locator('#route-length')).toHaveText(shortened);

  await page.reload();
  await page.getByRole('button', { name: /つづきから/ }).click();
  await expect(page.locator('#route-length')).toHaveText(shortened);
  expect((await readCheckpoint(page)).data.map[shortcut]).toBe('floor');
  expect(errors).toEqual([]);
});

test('@public v1.1 の公開版で保存した通路と報酬待ちを引き継ぐ', async ({ page }) => {
  const errors = watchErrors(page);
  const { data: prior, version } = oldCheckpoint;
  await storeInitial(page, STORAGE_KEYS.checkpoint, prior, version);
  await page.goto('./');
  await page.getByRole('button', { name: /つづきから/ }).click();
  await expect(page.locator('#wave-index')).toHaveText('WAVE 02');
  await expect(page.locator('#route-length')).toHaveText('経路 22マス');
  const saved = await readCheckpoint(page);
  expect(saved).toMatchObject({ version, data: { seed: prior.seed, guard: prior.guard, pendingBoon: true } });
  expect(saved.data.map).toEqual(prior.map);
  expect(saved.data.buildings).toEqual(prior.buildings);
  expect(saved.data.monsters.map(unit => unit.kind)).toEqual(prior.monsters.map(unit => unit.kind));
  await claim(page).click();
  await expect(boonChoices(page)).toHaveCount(3);
  await boonChoices(page).first().click();
  await expect(waveButton(page)).toBeVisible();
  const afterReward = await readCheckpoint(page);
  expect(afterReward.data.pendingBoon).toBe(false);
  expect(afterReward.data.map).toEqual(prior.map);
  expect(errors).toEqual([]);
});

test('@public v1.0 のセーブと遠征記録を標準難易度へ引き継ぐ', async ({ page }) => {
  const old: Record<string, unknown> = { ...oldCheckpoint.data, wave: 4, coreHp: 238, gold: 437 };
  for (const key of ['difficulty', 'mode', 'boons', 'pendingBoon']) delete old[key];
  const best = { wave: 10, victory: true, seed: 706, score: 13590, defeated: 86, mined: 12, built: 17, elapsed: 600 };
  await storeInitial(page, STORAGE_KEYS.checkpoint, old, 1);
  await storeInitial(page, STORAGE_KEYS.archive, { last: best, best }, 1);
  await page.goto('./');
  await page.getByRole('button', { name: '遠征記録' }).click();
  await expect(page.getByRole('row', { name: /標準 クリア/ })).toContainText('13,590');
  await expect(page.locator('.award-list li.is-earned').filter({ hasText: '勇者を退けし者' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: '閉じる', exact: true }).last().click();
  await page.getByRole('button', { name: /つづきから/ }).click();
  await expect(page.locator('#wave-index')).toHaveText('WAVE 05');
  await expect(page.locator('#stat-core')).toHaveText('238');
  await expect(page.locator('#stat-gold')).toHaveText('437');
  const updated = await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), STORAGE_KEYS.checkpoint);
  expect(updated).toMatchObject({ version: SAVE_VERSION, data: { seed: 706, wave: 4, difficulty: 'normal', pendingBoon: false } });
  expect(updated.data.map).toEqual(oldCheckpoint.data.map);
  await expect(page.locator('#route-length')).toHaveText('経路 22マス');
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
