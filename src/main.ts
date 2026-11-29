import '@fontsource-variable/cinzel';
import './styles/game.css';
import { Soundscape } from './audio/sound';
import { BOONS, BUILDINGS, BUILD_KEYS, DEFAULT_DIFFICULTY, MONSTERS, RULES, isBoon, isBuildingKind, isDifficulty, isMonsterKind } from './config';
import type { Difficulty, Tool } from './config';
import { FixedClock } from './game/clock';
import { ACHIEVEMENTS, achieved } from './game/expedition';
import { Simulation, newCheckpoint, outcomeScore } from './game/simulation';
import type { Check, Checkpoint, GameEvent } from './game/simulation';
import { Saves } from './game/storage';
import type { Result, Settings } from './game/storage';
import { DungeonView } from './render/view';
import { Dashboard } from './ui/dashboard';
import type { Modal, Tray, ViewState } from './ui/dashboard';
import { CORE_CELL, CORE_POINT, FIRST_GOLD, cellAt } from './world/map';

const saves = new Saves();
const settings = saves.settings();
const unlocked = saves.achievements();
const audio = new Soundscape(settings);
const clock = new FixedClock();
const canvas = document.querySelector<HTMLCanvasElement>('#dungeon')!;
const ui = new Dashboard(document.querySelector<HTMLElement>('#app')!);
const listeners = new AbortController();
const { signal } = listeners;
const cameraKeys = new Set<string>();
const view: ViewState = { selected: CORE_CELL, unit: null, tool: 'inspect', tray: null, paused: false, minimap: true, settings };
const titleDungeon = new Simulation(newCheckpoint(0x1d6a08c));
titleDungeon.useTool('well', cellAt(14, 11));
titleDungeon.useTool('well', cellAt(10, 15));
titleDungeon.useTool('flame', cellAt(10, 12));
titleDungeon.useTool('mine', FIRST_GOLD);
titleDungeon.takeEvents();

let scene: DungeonView | undefined;
let active: Simulation | undefined;
let modal: Modal | null = null;
let modalBack: Modal | null = null;
let result: Result | undefined;
let resultBest = 0;
let canRetry = false;
let rendering = true;
let pointer: { x: number; y: number } | null = null;
let pointerDirty = false;
let hover: number | null = null;
let lastFrame = performance.now();
let lastUI = 0;
let lastSave = lastFrame;
let warning = false;
let saveWarned = false;
let frameId = 0;
let capturing = false;

try {
  scene = new DungeonView(canvas, ui.effects);
  scene.controls.addEventListener('change', () => { pointerDirty = true; });
  scene.setQuality(view.settings.quality);
  scene.setGame(titleDungeon, true);
} catch {
  rendering = false;
  ui.displayError('このゲームには WebGL 2 が必要です。ブラウザのグラフィック アクセラレーションを有効にして、ページを再読み込みしてください。');
}

function showTitle() {
  active = undefined;
  modal = modalBack = null;
  if (ui.dialog.open) ui.dialog.close();
  scene?.setGame(titleDungeon, true);
  const record = saves.checkpoint();
  ui.title(record.status, record.status === 'valid' ? record.data : undefined);
  clearHover();
}

function enter(state: Checkpoint, restored: boolean) {
  const game = new Simulation(state);
  active = game;
  modal = modalBack = null;
  if (ui.dialog.open) ui.dialog.close();
  view.selected = CORE_CELL;
  view.unit = null;
  view.tool = 'inspect';
  view.tray = null;
  view.paused = false;
  warning = false;
  saveWarned = false;
  result = undefined;
  scene?.setGame(game, false);
  ui.enter(game, restored);
  unlockAchievements(game);
  saveProgress();
  clearHover();
  refresh();
  if (game.phase === 'victory') showResult(game, true, false);
  else canvas.focus({ preventScroll: true });
}

function saveProgress() {
  if (!active || (active.phase !== 'preparation' && active.phase !== 'victory')) return;
  lastSave = performance.now();
  if (!saves.saveCheckpoint(active.state) && !saveWarned) {
    saveWarned = true;
    ui.notify('このブラウザではセーブを保存できません。', true);
  }
}

function refresh() {
  if (active) ui.update(active, view, scene?.cameraCell ?? null);
}

function updateSettings(patch: Partial<Settings>, persist = true) {
  const prior = view.settings;
  view.settings = { ...prior, ...patch };
  audio.apply(view.settings);
  if (prior.quality !== view.settings.quality) scene?.setQuality(view.settings.quality);
  if (persist) saves.saveSettings(view.settings);
  refresh();
}

function renew() {
  const input = ui.dialog.querySelector<HTMLInputElement>('#map-seed')!;
  const raw = input.value.trim();
  let seed: number;
  if (raw === '') {
    seed = crypto.getRandomValues(new Uint32Array(1))[0];
  } else if (/^[0-9]{1,10}$/.test(raw) && Number(raw) <= 0xffffffff) {
    seed = Number(raw);
  } else {
    ui.dialog.querySelector<HTMLElement>('#seed-error')!.hidden = false;
    input.setAttribute('aria-invalid', 'true');
    input.focus();
    return;
  }
  const difficulty = ui.dialog.querySelector<HTMLInputElement>('input[name="difficulty"]:checked')?.value;
  enter(newCheckpoint(seed, difficulty && isDifficulty(difficulty) ? difficulty : DEFAULT_DIFFICULTY), false);
}

function openNew(seed?: number, difficulty?: Difficulty) {
  modalBack = modal === 'result' ? 'result' : null;
  modal = 'new';
  const status = saves.checkpoint().status;
  ui.showNew(status === 'valid' || status === 'invalid', seed, difficulty);
}

function resumeSave() {
  const record = saves.checkpoint();
  if (record.status === 'valid') enter(record.data, true);
  else ui.notify('セーブを読み込めません。', true);
}

function openPause() {
  modal = 'pause';
  modalBack = null;
  cameraKeys.clear();
  ui.showPause();
}

function dismiss() {
  if (modal === 'result') return;
  if (modalBack === 'result' && result) {
    modalBack = null;
    modal = 'result';
    ui.showResult(result, canRetry, resultBest);
  } else if (modalBack === 'pause') {
    openPause();
  } else {
    modal = modalBack = null;
    ui.dialog.close();
    if (active) canvas.focus({ preventScroll: true });
  }
}

function setTool(tool: Tool) {
  view.tool = view.tool === tool ? 'inspect' : tool;
  view.tray = view.tool === 'burst' || view.tool === 'regen' ? 'magic'
    : view.tool === 'training' || view.tool === 'infirmary' ? 'facilities' : null;
  refresh();
}

function setTray(tray: Tray) {
  view.tray = view.tray === tray ? null : tray;
  view.tool = 'inspect';
  refresh();
}

function cancelTool() {
  view.tray = null;
  view.tool = 'inspect';
  refresh();
}

function togglePause() {
  if (!active || active.phase === 'defeat' || active.phase === 'victory') return;
  view.paused = !view.paused;
  if (view.paused) saveProgress();
  refresh();
}

function operate(run: (game: Simulation) => Check) {
  if (!active || !rendering) return;
  if (view.paused) {
    ui.notify('一時停止を解除してから操作してください。', true);
    return;
  }
  const check = run(active);
  if (!check.ok) {
    ui.notify(check.message, true);
    return;
  }
  dispatch(active);
  saveProgress();
  refresh();
}

function dispatch(game: Simulation) {
  const events = game.takeEvents();
  let progress = false;
  for (const event of events) {
    audio.handle(event);
    scene?.play(event);
    updateLog(event, game);
    if (event.type === 'mine' || event.type === 'build' || event.type === 'fall' || event.type === 'wave-clear') progress = true;
  }
  if (progress) unlockAchievements(game);
}

function unlockAchievements(game: Simulation) {
  const additions = achieved(game.state.stats, game.clearedWaves, game.state.difficulty).filter(id => !unlocked.has(id));
  for (const id of additions) {
    unlocked.add(id);
    ui.logEvent('実績解除　' + ACHIEVEMENTS[id].name, 'gold');
  }
  if (additions.length) saves.saveAchievements(unlocked);
}

function showResult(game: Simulation, victory: boolean, record: boolean) {
  const { stats, seed, wave, difficulty, mode } = game.state;
  result = { ...stats, victory, seed, wave, difficulty, mode, score: outcomeScore(game.state) };
  if (record) saves.saveResult(result);
  resultBest = saves.archive()?.records.find(entry => entry.mode === mode && entry.difficulty === difficulty)?.score ?? result.score;
  const checkpoint = saves.checkpoint();
  canRetry = !victory && checkpoint.status === 'valid' && checkpoint.data.seed === seed
    && checkpoint.data.mode === mode && checkpoint.data.difficulty === difficulty && checkpoint.data.wave === wave - 1;
  modal = 'result';
  modalBack = null;
  ui.showResult(result, canRetry, resultBest);
}

function nextDepth() {
  const game = active;
  if (!game || !game.enterEndless().ok) return;
  modal = modalBack = null;
  result = undefined;
  ui.dialog.close();
  cancelTool();
  dispatch(game);
  saveProgress();
  canvas.focus({ preventScroll: true });
}

async function captureDungeon() {
  const game = active;
  if (!game || !scene || !rendering || capturing) return;
  capturing = true;
  try {
    const png = await scene.capture();
    if (!png) throw new Error('Capture unavailable');
    const url = URL.createObjectURL(png);
    const link = document.createElement('a');
    link.href = url;
    link.download = `dungeon-core-${game.state.seed}-wave-${game.waveNumber}.png`;
    (ui.dialog.open ? ui.dialog : document.body).append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    ui.notify('3D画面を撮影できませんでした。', true);
  } finally {
    capturing = false;
  }
}

function toggleMinimap() {
  if (!active) return;
  view.minimap = !view.minimap;
  refresh();
}

function updateLog(event: GameEvent, game: Simulation) {
  switch (event.type) {
    case 'mine':
      pointerDirty = true;
      if (event.amount) ui.logEvent(event.terrain === 'gold' ? `金鉱脈を採掘　+${event.amount} GOLD` : `魔力鉱脈を採掘　+${event.amount} MANA`, event.terrain === 'gold' ? 'gold' : 'violet');
      break;
    case 'build': ui.logEvent(BUILDINGS[event.kind].name + 'を建設', 'gold'); break;
    case 'upgrade': ui.logEvent(BUILDINGS[event.kind].name + 'を Lv. ' + event.level + ' に強化', 'gold'); break;
    case 'summon': ui.logEvent(MONSTERS[event.kind].name + 'を召喚', 'violet'); break;
    case 'guard': ui.logEvent('魔物の防衛地点を移動', 'violet'); break;
    case 'hit':
      if (!warning && event.at.x === CORE_POINT.x && event.at.z === CORE_POINT.z && game.phase === 'defense'
        && game.state.coreHp <= RULES.coreHp * 0.3) {
        warning = true;
        ui.logEvent('コアの耐久値が低下', 'danger');
        ui.notify('コアの耐久値が残りわずかです。', true);
        audio.play('warning');
      }
      break;
    case 'fall':
      if (event.team === 'monster') ui.logEvent(event.name + 'が倒れた', 'danger');
      if (event.name === '勇者') ui.logEvent('勇者を撃破', 'gold');
      break;
    case 'wave-start':
      warning = false;
      ui.logEvent(`第${event.wave}波の侵入が始まった`, 'danger');
      ui.notify(`第${event.wave}波　${game.wave.name}`);
      break;
    case 'wave-clear':
      ui.logEvent(`第${event.wave}波を防衛　+${event.gold} GOLD`, 'gold');
      ui.notify(`第${event.wave}波 防衛成功　+${event.gold} GOLD　+${event.mana} MANA`, false, 3.8);
      saveProgress();
      break;
    case 'boon':
      ui.logEvent(BOONS[event.boon].name + 'を獲得', 'gold');
      break;
    case 'endless':
      ui.logEvent('深層防衛に進んだ', 'violet');
      ui.notify('冒険者の新たな遠征隊が近づいています。');
      break;
    case 'result': showResult(game, event.victory, true); break;
  }
}

ui.root.addEventListener('click', event => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest<HTMLButtonElement>('button[data-action]');
  if (!button || button.disabled) return;
  const { action, value } = button.dataset;
  if (action === 'reload') {
    location.reload();
    return;
  }
  if (!rendering) return;
  audio.unlock();
  audio.play('ui');

  switch (action) {
    case 'new': openNew(); break;
    case 'same-seed': openNew(result?.seed, result?.difficulty); break;
    case 'confirm-new': renew(); break;
    case 'continue': resumeSave(); break;
    case 'settings':
      modalBack = modal === 'pause' ? 'pause' : null;
      modal = 'settings';
      ui.showSettings(view.settings);
      break;
    case 'help':
      modalBack = modal === 'pause' ? 'pause' : null;
      modal = 'help';
      ui.showHelp();
      break;
    case 'credits':
      modal = 'credits';
      ui.showCredits();
      break;
    case 'records':
      modalBack = modal === 'pause' ? 'pause' : null;
      modal = 'records';
      ui.showRecords(saves.archive(), unlocked);
      break;
    case 'close': dismiss(); break;
    case 'pause-menu': if (active) openPause(); break;
    case 'pause': togglePause(); break;
    case 'capture': void captureDungeon(); break;
    case 'map-toggle': toggleMinimap(); break;
    case 'map-focus': {
      const cell = event.detail > 0 ? ui.minimap.cellUnder(event.clientX, event.clientY) : view.selected ?? CORE_CELL;
      if (cell !== null && active) scene?.focus(cell);
      break;
    }
    case 'speed': updateSettings({ speed: view.settings.speed === 3 ? 1 : view.settings.speed === 1 ? 2 : 3 }); break;
    case 'exit':
      modalBack = 'pause';
      modal = 'exit';
      ui.showExit(active?.phase === 'defense');
      break;
    case 'confirm-exit':
      saveProgress();
      showTitle();
      break;
    case 'return-title': showTitle(); break;
    case 'tool':
      if (value && (value === 'mine' || value === 'guard' || value === 'burst' || value === 'regen' || isBuildingKind(value))) setTool(value);
      break;
    case 'tray': if (value === 'summon' || value === 'magic' || value === 'facilities') setTray(value); break;
    case 'summon': if (value && isMonsterKind(value)) operate(game => game.summon(value)); break;
    case 'upgrade': if (view.selected !== null) operate(game => game.upgrade(view.selected!)); break;
    case 'boon-menu':
      if (active?.phase === 'preparation' && active.state.pendingBoon && !view.paused) {
        modal = 'boon';
        ui.showBoons(active.boonChoices, active.state.wave);
      }
      break;
    case 'choose-boon':
      if (modal === 'boon' && value && isBoon(value)) {
        const game = active;
        if (game?.chooseBoon(value).ok) {
          dismiss();
          dispatch(game);
          saveProgress();
          refresh();
        }
      }
      break;
    case 'endless': if (modal === 'result') nextDepth(); break;
    case 'start-wave':
      saveProgress();
      operate(game => game.startWave());
      break;
  }
  if (active && !modal && event.detail > 0) canvas.focus({ preventScroll: true });
}, { signal });

ui.dialog.addEventListener('cancel', event => {
  event.preventDefault();
  dismiss();
}, { signal });
ui.dialog.addEventListener('keydown', event => {
  if (modal === 'new' && event.key === 'Enter' && (event.target as HTMLElement).id === 'map-seed') {
    event.preventDefault();
    renew();
  }
}, { signal });
ui.dialog.addEventListener('input', event => {
  const target = event.target;
  if (target instanceof HTMLInputElement && target.id === 'volume') {
    updateSettings({ volume: target.valueAsNumber / 100 }, false);
    ui.dialog.querySelector<HTMLOutputElement>('#volume-value')!.value = target.value + '%';
  }
}, { signal });
ui.dialog.addEventListener('change', event => {
  const target = event.target;
  if (target instanceof HTMLInputElement && target.id === 'mute') updateSettings({ muted: target.checked });
  if (target instanceof HTMLInputElement && target.id === 'ambience') updateSettings({ ambience: target.checked });
  if (target instanceof HTMLInputElement && target.name === 'difficulty' && isDifficulty(target.value)) ui.describeDifficulty(target.value);
  if (target instanceof HTMLInputElement && target.id === 'volume') saves.saveSettings(view.settings);
  if (target instanceof HTMLSelectElement && target.id === 'quality') {
    const quality = target.value;
    if (quality === 'low' || quality === 'medium' || quality === 'high') updateSettings({ quality });
  }
}, { signal });

function clearHover() {
  pointer = null;
  pointerDirty = false;
  hover = null;
  delete canvas.dataset.cell;
}

canvas.addEventListener('pointermove', event => {
  if (active && rendering) {
    pointer = { x: event.clientX, y: event.clientY };
    pointerDirty = true;
  }
}, { signal });
canvas.addEventListener('pointerleave', clearHover, { signal });
canvas.addEventListener('mousedown', event => {
  if (event.button === 1) event.preventDefault();
}, { signal });
canvas.addEventListener('contextmenu', event => {
  if (!active) return;
  event.preventDefault();
  cancelTool();
}, { signal });
canvas.addEventListener('click', event => {
  if (!active || !scene || !rendering || modal || event.button !== 0) return;
  const pick = scene.pick(event.clientX, event.clientY, view.tool === 'inspect');
  if (!pick) return;
  canvas.focus({ preventScroll: true });
  audio.unlock();
  view.selected = pick.cell;
  view.unit = pick.unit ?? null;
  if (view.tool === 'inspect') {
    audio.play('ui');
    refresh();
  } else {
    operate(game => game.useTool(view.tool, pick.cell));
  }
}, { signal });

window.addEventListener('keydown', event => {
  if (event.ctrlKey || event.metaKey || event.altKey || !active || modal || !rendering) return;
  audio.unlock();
  if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE'].includes(event.code)) {
    cameraKeys.add(event.code);
    event.preventDefault();
    return;
  }
  if (event.repeat) return;
  if (event.code === 'Space' && !(event.target instanceof HTMLButtonElement)) {
    event.preventDefault();
    togglePause();
    audio.play('ui');
  } else if (event.code === 'Escape') {
    if (view.tool !== 'inspect' || view.tray) cancelTool();
    else openPause();
    event.preventDefault();
  } else if (event.code === 'KeyF') {
    scene?.focus();
  } else if (event.code === 'KeyM') {
    toggleMinimap();
  } else if (event.code === 'KeyP') {
    void captureDungeon();
  } else if (event.code === 'KeyB') {
    setTray('facilities');
  } else if (event.code === 'KeyX' || event.code === 'KeyC') {
    setTool(event.code === 'KeyX' ? 'burst' : 'regen');
  } else if (/^(Digit|Numpad)[1-9]$/.test(event.code)) {
    const index = Number(event.code.slice(-1)) - 1;
    if (index === 8) setTray('summon');
    else setTool(BUILD_KEYS[index]);
    audio.play('ui');
  }
}, { signal });
window.addEventListener('keyup', event => cameraKeys.delete(event.code), { signal });
window.addEventListener('blur', () => cameraKeys.clear(), { signal });
window.addEventListener('pagehide', saveProgress, { signal });
document.addEventListener('visibilitychange', () => {
  lastFrame = performance.now();
  cameraKeys.clear();
  clearHover();
  audio.setVisible(!document.hidden);
  clock.advance(0, 1, true, () => {});
  if (document.hidden) {
    saveProgress();
    refresh();
  }
}, { signal });
canvas.addEventListener('webglcontextlost', event => {
  event.preventDefault();
  rendering = false;
  saveProgress();
  ui.displayError('グラフィック接続が中断されました。描画が戻らない場合は、ページを再読み込みしてください。');
}, { signal });
canvas.addEventListener('webglcontextrestored', () => {
  rendering = true;
  lastFrame = performance.now();
  ui.hideError();
}, { signal });

function frame(now: number) {
  const elapsed = Math.min(0.12, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  const sleeping = document.hidden || !rendering;
  const paused = view.paused || modal !== null || sleeping;
  const game = active;
  if (game) {
    clock.advance(elapsed, view.settings.speed, paused, dt => game.step(dt));
    dispatch(game);
    if (now - lastUI > 94) {
      lastUI = now;
      refresh();
    }
    if (!paused && game.phase === 'preparation' && now - lastSave > 12000) saveProgress();
  }
  if (scene && !sleeping) {
    if (!modal) scene.moveCamera(cameraKeys, elapsed);
    if (game) {
      if (pointer && pointerDirty && !modal) {
        pointerDirty = false;
        const next = scene.pick(pointer.x, pointer.y, false)?.cell ?? null;
        if (next !== hover) {
          hover = next;
          if (hover === null) delete canvas.dataset.cell;
          else canvas.dataset.cell = String(hover);
        }
      }
      const check = hover === null ? undefined : game.checkTool(view.tool, hover);
      const distanceSaved = hover !== null && view.tool === 'mine' && check?.ok ? game.miningRouteGain(hover) : 0;
      ui.toolFeedback(check, distanceSaved);
      scene.mark(view.selected, hover, view.tool, check?.ok === true);
    }
    scene.draw(elapsed, paused && !!game);
    if (game) scene.placeLabels(ui.labels, ui.guideCell);
  }
  frameId = requestAnimationFrame(frame);
}

showTitle();
frameId = requestAnimationFrame(frame);

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    cancelAnimationFrame(frameId);
    listeners.abort();
    scene?.dispose();
    void audio.dispose();
  });
}
