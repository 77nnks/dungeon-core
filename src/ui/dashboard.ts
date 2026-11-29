import {
  BOONS, BUILDINGS, BUILD_KEYS, DEFAULT_DIFFICULTY, DIFFICULTIES, ENEMIES, MONSTERS, RULES, SPELLS,
  SUPPORT_BUILDINGS, WAVES, buildingLevelFactor, buildingUpgradeCost, isBuildingKind,
} from '../config';
import type { Boon, Difficulty, Tool } from '../config';
import type { Achievement } from '../game/expedition';
import { unitName } from '../game/simulation';
import type { Check, Checkpoint, Simulation } from '../game/simulation';
import type { Archive, Result, Settings } from '../game/storage';
import { FIRST_GOLD, cellAt, pointAt } from '../world/map';
import type { Terrain } from '../world/map';
import { icon } from './icons';
import type { Icon } from './icons';
import { boonCards, difficultyPicker, formatNumber, journal, waveLabel } from './expedition';
import { Minimap } from './minimap';
import { version } from '../../package.json';

const VERSION = version;
export type Tray = 'summon' | 'magic' | 'facilities' | null;
export type Modal = 'new' | 'settings' | 'help' | 'credits' | 'pause' | 'exit' | 'result' | 'boon' | 'records';
export type SaveStatus = 'valid' | 'none' | 'invalid' | 'unavailable';
export interface ViewState {
  selected: number | null;
  unit: number | null;
  tool: Tool;
  tray: Tray;
  paused: boolean;
  minimap: boolean;
  settings: Settings;
}

const terrainInfo: Record<Terrain, { name: string; icon: Icon; text: string }> = {
  rock: { name: '岩盤', icon: 'rock', text: '開拓済みの床に接続した岩盤を掘り、部屋や通路を広げられます。' },
  gold: { name: '金鉱脈', icon: 'gold', text: '採掘するとゴールドを獲得します。' },
  mana: { name: '魔力鉱脈', icon: 'mana', text: '採掘するとマナを獲得します。' },
  floor: { name: '石畳', icon: 'floor', text: '施設や罠を置くことができます。建設しても通行できます。' },
  core: { name: 'ダンジョンコア', icon: 'core', text: 'この心臓が破壊されると遠征は終了します。冒険者の侵入から守り抜きましょう。' },
  gate: { name: '侵入口', icon: 'gate', text: '冒険者はここから侵入します。床の矢印はコアへの最短経路です。' },
};

const statusMessages: Record<SaveStatus, string> = {
  valid: '', none: '', invalid: '保存データを読み込めません。ニューゲームは開始できます。',
  unavailable: 'ブラウザの設定によりプレイを保存できません。',
};

const shortNames: Partial<Record<Tool, string>> = {
  well: '魔力室', spike: '鉄杭罠', flame: '火炎罠', turret: '魔力砲', guard: '防衛地点',
};
const time = (value: number) => `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}`;
const two = (value: number) => String(value).padStart(2, '0');
const trayNames = { summon: '召喚', magic: '魔法', facilities: '補助施設' } as const;

function action(actionName: string, label: string, classes = 'button-sub') {
  return `<button type="button" class="${classes}" data-action="${actionName}">${label}</button>`;
}

function resource(kind: 'gold' | 'mana' | 'core', label: string, meta: string) {
  return `<div class="resource resource-${kind}">
    <span class="resource-emblem">${icon(kind)}</span>
    <div class="resource-info"><div class="resource-label">${label}</div>
      <div class="resource-values"><strong id="stat-${kind}">—</strong><small id="stat-${kind}-meta">${meta}</small></div>
      ${kind === 'core' ? `<progress id="top-health" class="health" aria-label="コア耐久値" max="${RULES.coreHp}"></progress>` : ''}
    </div></div>`;
}

function toolName(tool: Tool) {
  if (tool === 'mine') return '採掘';
  if (tool === 'guard') return '防衛地点';
  if (tool === 'inspect') return '調査';
  return tool === 'burst' || tool === 'regen' ? SPELLS[tool].name : BUILDINGS[tool].name;
}

function toolButton(kind: Tool | Exclude<Tray, null>, key: string, tooltip: string) {
  const isTray = kind === 'summon' || kind === 'magic' || kind === 'facilities';
  const name = isTray ? trayNames[kind] : toolName(kind);
  const label = isTray ? name : shortNames[kind] ?? name;
  const tint = isBuildingKind(kind) ? BUILDINGS[kind].color : kind === 'guard' ? '#8ed6cc' : '#caa4ef';
  const symbol: Icon = kind === 'inspect' ? 'search' : kind;
  return `<button type="button" class="tool-button tool-${kind}" style="--tool-color:${tint}" data-action="${isTray ? 'tray' : 'tool'}" data-value="${kind}"
    aria-label="${name}" aria-pressed="false" title="${tooltip}">${key ? `<kbd>${key}</kbd>` : ''}${icon(symbol)}<span>${label}</span></button>`;
}

function shell() {
  return `
    <section class="title-screen" id="title-screen" aria-labelledby="game-title">
      <div class="title-shade"></div>
      <div class="title-frame" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
      <div class="title-content">
        <div class="title-sign" aria-hidden="true">${icon('core')}</div>
        <p class="title-kicker">ダンジョンの心臓</p>
        <h1 id="game-title"><span>DUNGEON</span><span>CORE</span></h1>
        <p class="tagline">勇者が攻略するダンジョンを、<br />あなた自身が作る。</p>
        <div class="title-actions">
          <button type="button" class="button-primary title-action" data-action="new">
            ${icon('play')}<span>ニューゲーム<small lang="en">NEW GAME</small></span>${icon('arrow', 'button-arrow')}
          </button>
          <button type="button" class="button-sub title-action" id="continue-game" data-action="continue" disabled>
            ${icon('return')}<span>つづきから<small id="continue-caption" lang="en">CONTINUE</small></span>
          </button>
          <p id="title-status" class="title-status" role="status" hidden></p>
        </div>
        <nav class="title-nav" aria-label="タイトルメニュー">
          ${action('help', icon('book') + '遊び方', 'link-button')}
          ${action('records', icon('award') + '遠征記録', 'link-button')}
          ${action('settings', icon('settings') + '設定', 'link-button')}
          ${action('credits', icon('info') + 'クレジット', 'link-button')}
        </nav>
      </div>
      <div class="title-meta"><span>マウス ＋ キーボード</span><span>v${VERSION}</span></div>
    </section>
    <section id="hud" class="hud" aria-label="ダンジョン操作" hidden>
      <div class="game-vignette"></div>
      <div class="world-labels" aria-hidden="true">
        <span id="label-core" class="map-pin map-pin-core">${icon('core')} コア</span>
        <span id="label-gate" class="map-pin map-pin-gate">${icon('gate')} 侵入口</span>
        <span id="label-ore" class="map-pin map-pin-ore">${icon('mine')} 金鉱脈</span>
        <span id="label-placement" class="map-pin map-pin-placement"></span>
      </div>
      <header class="hud-header">
        <div class="hud-brand">${icon('core')}<div><strong>DUNGEON CORE</strong><small>ダンジョンの心臓</small></div></div>
        <div class="hud-resources">
          ${resource('gold', 'GOLD', '')}
          ${resource('mana', 'MANA', '')}
          ${resource('core', 'CORE HP', '/ ' + RULES.coreHp)}
        </div>
        <div class="hud-command">
          <div class="header-wave" title="現在のウェーブ"><span id="header-mode">WAVE</span><strong id="header-wave">01<span>/10</span></strong></div>
          ${action('speed', '<span id="speed-label">1×</span>', 'square-button speed-button')}
          <button type="button" class="square-button" data-action="pause" id="pause-button" title="一時停止 (Space)" aria-label="一時停止">${icon('pause')}</button>
          <button type="button" class="square-button" data-action="pause-menu" title="メニュー (Esc)" aria-label="メニュー">${icon('menu')}</button>
        </div>
      </header>
      <div class="left-stack">
        <aside class="panel inspect-panel" aria-label="選択中">
          <div class="panel-heading">${icon('search')} <span id="inspect-heading">選択中</span></div>
          <div class="panel-content inspector" id="inspector"></div>
        </aside>
        <aside id="guide-panel" class="panel guide-panel" aria-label="最初の防衛">
          <div class="panel-heading">${icon('book')} 最初の防衛 <span id="guide-step" class="section-meta"></span></div>
          <div id="guide-body" class="panel-content guide-content"></div>
        </aside>
      </div>
      <div class="right-stack">
        <aside class="panel wave-panel" aria-label="ウェーブ情報">
          <div class="panel-heading">${icon('shield')} 防衛戦 <span id="phase-label" class="phase-label">準備中</span></div>
          <div class="panel-content wave-content">
            <div class="wave-caption"><p class="wave-index" id="wave-index">WAVE 01</p><small id="difficulty-badge"></small></div>
            <h2 id="wave-name"></h2>
            <p class="wave-hint" id="wave-hint"></p>
            <div id="wave-roster" class="wave-roster"></div>
            <div class="wave-reward" id="wave-reward"></div>
            <button type="button" id="claim-boon" class="button-primary start-wave" data-action="boon-menu" hidden>${icon('award')} 報酬を選ぶ${icon('arrow', 'button-arrow')}</button>
            <button type="button" id="start-wave" class="button-primary start-wave" data-action="start-wave">${icon('swords')} <span>ウェーブ開始</span>${icon('arrow', 'button-arrow')}</button>
            <details class="carried-boons" id="carried-boons" hidden><summary id="boon-count"></summary><ul id="boon-list"></ul></details>
          </div>
        </aside>
        <aside class="panel minimap-panel" aria-label="ミニマップ">
          <div class="panel-heading">${icon('map')} ミニマップ
            <button type="button" class="minimap-toggle" id="minimap-toggle" data-action="map-toggle" aria-controls="minimap-body" aria-expanded="true" title="表示を切り替え (M)"><kbd>M</kbd><span>たたむ</span></button>
          </div>
          <div class="minimap-body" id="minimap-body">
            <button type="button" id="minimap-navigate" class="minimap-navigate" data-action="map-focus" aria-label="ミニマップで視点を移動" aria-describedby="minimap-help">
              <canvas id="minimap-canvas" aria-hidden="true"></canvas>
            </button>
            <div class="minimap-legend"><span class="legend-route" id="route-length" title="侵入口からコアまでの距離"></span>
              <span class="legend-shortcut" id="legend-shortcut" hidden>近道候補</span><span class="legend-core">コア</span>
              <span class="legend-ally">魔物</span><span class="legend-enemy">冒険者</span>
              <small id="minimap-help">クリックで視点移動</small></div>
          </div>
        </aside>
        <aside class="panel events-panel" aria-label="防衛記録">
          <div class="panel-heading">${icon('log')} 防衛記録</div>
          <ul id="event-list" class="event-list"></ul>
        </aside>
      </div>
      <div class="notice" id="notice" role="status" aria-live="polite" hidden><span id="notice-text"></span></div>
      <div class="pause-notice" id="pause-notice" hidden>${icon('pause')} 一時停止中 <kbd>Space</kbd> で再開</div>
      <div class="hud-bottom">
        <div class="action-tray panel" id="action-tray" hidden></div>
        <div class="toolbar panel" aria-label="ダンジョンツール" role="group">
          ${BUILD_KEYS.map((item, i) => toolButton(item, String(i + 1),
            isBuildingKind(item) ? `${BUILDINGS[item].name} · ${BUILDINGS[item].cost} GOLD` : toolName(item))).join('')}
          ${toolButton('facilities', 'B', '訓練室と回復室')}
          ${toolButton('summon', '9', '魔物の召喚')}
          ${toolButton('magic', '', '特殊魔法 (X / C)')}
        </div>
        <div class="keyboard-hints" aria-label="カメラと操作">
          <span><kbd>WASD</kbd> 移動</span><span><kbd>Q E</kbd> 回転</span><span>ホイール ズーム</span><span><kbd>F</kbd> コアへ</span><span><kbd>Esc</kbd> キャンセル</span>
        </div>
      </div>
    </section>
    <div id="effects-overlay" class="effects-overlay" aria-hidden="true"></div>
    <dialog id="game-dialog" class="game-dialog" aria-labelledby="dialog-title"></dialog>
    <div id="render-error" class="render-error" role="alert" hidden>
      <div class="panel"><div class="panel-heading">${icon('warning')} 描画エラー</div><div class="panel-content">
        <h2>ダンジョンを描画できません</h2>
        <p id="render-error-message"></p>
        ${action('reload', 'ページを再読み込み', 'button-primary')}
      </div></div>
    </div>`;
}

function rows(values: [string, string][]) {
  return `<dl class="detail-list">${values.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
}

export class Dashboard {
  readonly dialog: HTMLDialogElement;
  readonly effects: HTMLElement;
  readonly labels: { core: HTMLElement; gate: HTMLElement; ore: HTMLElement; placement: HTMLElement };
  readonly minimap: Minimap;
  guideCell: number | null = null;
  private readonly refs = new Map<string, HTMLElement>();
  private readonly buttons: HTMLButtonElement[];
  private inspectorKey = '';
  private waveKey = '';
  private guideKey = '';
  private trayKey: Tray = null;
  private noticeUntil = 0;
  private log: { text: string; type: string }[] = [];

  constructor(readonly root: HTMLElement) {
    this.root.innerHTML = shell();
    this.dialog = this.get<HTMLDialogElement>('game-dialog');
    this.effects = this.get('effects-overlay');
    this.labels = { core: this.get('label-core'), gate: this.get('label-gate'), ore: this.get('label-ore'), placement: this.get('label-placement') };
    this.minimap = new Minimap(this.get<HTMLCanvasElement>('minimap-canvas'));
    this.buttons = Array.from(this.root.querySelectorAll<HTMLButtonElement>('.tool-button'));
  }

  title(status: SaveStatus, checkpoint?: Checkpoint) {
    this.get('hud').hidden = true;
    this.get('title-screen').hidden = false;
    this.get<HTMLButtonElement>('continue-game').disabled = status !== 'valid';
    let caption = 'CONTINUE';
    if (checkpoint) {
      const difficulty = DIFFICULTIES[checkpoint.difficulty].name;
      caption = checkpoint.mode === 'campaign' && checkpoint.wave === WAVES.length
        ? `勇者撃破 · ${difficulty}`
        : `WAVE ${two(checkpoint.wave + 1)} · ${difficulty}`;
    }
    this.text('continue-caption', caption);
    this.text('title-status', statusMessages[status]);
    this.get('title-status').hidden = !statusMessages[status];
  }

  enter(game: Simulation, restored: boolean) {
    this.get('title-screen').hidden = true;
    this.get('hud').hidden = false;
    this.get('notice').hidden = true;
    this.inspectorKey = '';
    this.waveKey = '';
    this.guideKey = '';
    this.guideCell = null;
    this.trayKey = null;
    this.get('action-tray').hidden = true;
    this.log = [];
    this.logEvent(restored ? game.phase === 'victory' ? 'クリア時点の記録を復元' : '準備フェーズの記録を復元' : 'ダンジョンコアが覚醒', 'violet');
    this.logEvent(`シード #${game.state.seed} · ${DIFFICULTIES[game.state.difficulty].name}`, '');
  }

  update(game: Simulation, view: ViewState, camera: number | null) {
    const { state } = game;
    this.text('stat-gold', formatNumber(state.gold));
    this.text('stat-mana', formatNumber(state.mana));
    this.text('stat-core', String(Math.ceil(state.coreHp)));
    const income = game.income;
    const generating = game.phase === 'defense' || (game.phase === 'preparation' && state.remainingYield > 0);
    this.text('stat-gold-meta', generating && income.gold > 0 ? `+${income.gold.toFixed(1)}/秒` : '');
    this.text('stat-mana-meta', generating ? `+${income.mana.toFixed(1)}/秒` : '');
    this.get<HTMLProgressElement>('top-health').value = state.coreHp;
    this.get('top-health').classList.toggle('critical', state.coreHp < RULES.coreHp * 0.30);
    this.text('speed-label', `${view.settings.speed}×`);
    this.get('pause-notice').hidden = !view.paused || game.phase === 'victory' || game.phase === 'defeat';
    this.updateControls(game, view);
    this.updateWave(game, view.paused);
    this.updateInspector(game, view);
    this.updateGuide(game);
    this.get('minimap-body').hidden = !view.minimap;
    const toggle = this.get('minimap-toggle');
    const expanded = String(view.minimap);
    if (toggle.getAttribute('aria-expanded') !== expanded) toggle.setAttribute('aria-expanded', expanded);
    const toggleLabel = toggle.querySelector('span')!;
    const label = view.minimap ? 'たたむ' : '開く';
    if (toggleLabel.textContent !== label) toggleLabel.textContent = label;
    if (view.minimap) {
      const shortcuts = view.tool === 'mine' ? game.miningShortcuts : [];
      this.text('route-length', `経路 ${game.route.length - 1}マス`);
      this.get('legend-shortcut').hidden = shortcuts.length === 0;
      this.minimap.draw(game, view.selected, camera, shortcuts);
    }
    if (!this.get('notice').hidden && performance.now() > this.noticeUntil) this.get('notice').hidden = true;
  }

  toolFeedback(check?: Check, distanceSaved = 0) {
    const node = this.root.querySelector<HTMLElement>('#tool-feedback');
    if (!node) return;
    let text = 'マップ上でタイルを選択';
    if (check) text = check.ok ? 'クリックで実行' : check.message;
    if (distanceSaved > 0) text = `掘ると侵入経路が ${distanceSaved} マス短くなります`;
    if (text !== node.textContent) node.textContent = text;
    node.classList.toggle('is-invalid', check?.ok === false);
    node.classList.toggle('is-valid', check?.ok === true);
  }

  logEvent(text: string, type: string) {
    this.log.unshift({ text, type });
    this.log.length = Math.min(4, this.log.length);
    const list = this.get('event-list');
    list.replaceChildren(...this.log.map(entry => {
      const li = document.createElement('li');
      li.className = entry.type;
      li.textContent = entry.text;
      return li;
    }));
  }

  notify(message: string, error = false, seconds = 2.6) {
    const notice = this.get('notice');
    if (this.get('hud').hidden) {
      const status = this.get('title-status');
      status.hidden = false;
      status.textContent = message;
      return;
    }
    notice.hidden = false;
    notice.classList.toggle('notice-error', error);
    this.text('notice-text', message);
    this.noticeUntil = performance.now() + seconds * 1000;
  }

  displayError(message: string) {
    this.get('render-error').hidden = false;
    this.text('render-error-message', message);
  }

  hideError() {
    this.get('render-error').hidden = true;
  }

  showModal(mode: Modal, title: string, contents: string, footer: string, dismissible = true) {
    this.dialog.dataset.mode = mode;
    this.dialog.innerHTML = `
      <div class="dialog-top">${icon(mode === 'boon' || mode === 'records' ? 'award' : mode === 'help' ? 'book' : mode === 'settings' ? 'settings' : 'core')}
        ${dismissible ? `<button type="button" class="square-button dialog-close" data-action="close" aria-label="閉じる">${icon('cross')}</button>` : ''}
      </div><h2 id="dialog-title">${title}</h2><div class="dialog-body">${contents}</div><div class="dialog-actions">${footer}</div>`;
    if (!this.dialog.open) this.dialog.showModal();
    const focus = this.dialog.querySelector<HTMLElement>('[autofocus]');
    focus?.focus();
  }

  showNew(hasSave: boolean, seed?: number, difficulty = DEFAULT_DIFFICULTY) {
    const warning = hasSave ? '<p class="dialog-warning">ニューゲームを開始すると、現在のセーブは上書きされます。</p>' : '';
    this.showModal('new', '新しいダンジョン', `
      ${difficultyPicker(difficulty)}
      <label class="setting-label" for="map-seed">マップシード</label>
      <input id="map-seed" inputmode="numeric" autocomplete="off" pattern="[0-9]*" maxlength="10" placeholder="空欄でランダム生成" value="${seed ?? ''}" />
      <p class="setting-help">同じシードで初期通路と鉱脈の配置を再現できます。</p>
      <p class="dialog-warning" id="seed-error" hidden>0〜4294967295 の整数を入力してください。</p>${warning}`,
    action('close', '戻る') + action('confirm-new', icon('play') + 'ダンジョンへ', 'button-primary'));
  }

  describeDifficulty(difficulty: Difficulty) {
    this.text('difficulty-description', DIFFICULTIES[difficulty].description);
  }

  showBoons(choices: readonly Boon[], wave: number) {
    this.showModal('boon', '防衛報酬', boonCards(choices, wave), action('close', 'あとで選ぶ'));
  }

  showRecords(archive: Archive | null, unlocked: ReadonlySet<Achievement>) {
    this.showModal('records', '遠征記録', journal(archive, unlocked), action('close', '閉じる', 'button-primary'));
  }

  showSettings(settings: Settings) {
    this.showModal('settings', '設定', `
      <div class="settings-row"><label for="volume">${icon('sound')} 音量</label><output id="volume-value" for="volume">${Math.round(settings.volume * 100)}%</output></div>
      <input id="volume" type="range" min="0" max="100" value="${Math.round(settings.volume * 100)}" />
      <div class="settings-checks"><label class="settings-check"><input id="mute" type="checkbox" ${settings.muted ? 'checked' : ''}> ミュート</label>
      <label class="settings-check"><input id="ambience" type="checkbox" ${settings.ambience ? 'checked' : ''}> 環境音</label></div>
      <label class="setting-label" for="quality">描画品質</label>
      <select id="quality"><option value="low" ${settings.quality === 'low' ? 'selected' : ''}>低 · ブルームと影をオフ</option>
        <option value="medium" ${settings.quality === 'medium' ? 'selected' : ''}>中 · 解像度と影を軽量化</option>
        <option value="high" ${settings.quality === 'high' ? 'selected' : ''}>高 · 高解像度の影とブルーム</option></select>
    `, action('close', '閉じる', 'button-primary'));
  }

  showHelp() {
    this.showModal('help', '遊び方', `
      <ol class="help-steps">
        <li><strong>採掘</strong><span>床に接した岩盤や鉱脈を掘ります。ミニマップで近道候補を探し、該当する岩にカーソルを合わせると、掘ったときに経路が何マス短くなるかを確認できます。</span></li>
        <li><strong>建設と召喚</strong><span>召喚室を建て、召喚メニューから魔物を編成します。魔力砲台と罠で侵入路を守り、「防衛地点」で魔物の待機場所を指定します。</span></li>
        <li><strong>10ウェーブを防衛</strong><span>戦闘は自動で進みます。追加召喚と魔法で支援し、各ウェーブの報酬を選んで次へ。勇者を倒すと、同じ拠点で深層防衛に挑めます。</span></li>
      </ol><div class="help-keys">
        <span><kbd>左クリック</kbd> 選択・配置</span><span><kbd>右クリック</kbd> キャンセル</span>
        <span><kbd>ホイール</kbd> ズーム</span><span><kbd>中ドラッグ</kbd> カメラ移動</span>
        <span><kbd>WASD</kbd> カメラ移動</span><span><kbd>Q E</kbd> 視点回転</span>
        <span><kbd>1–9</kbd> ツール・召喚</span><span><kbd>X C</kbd> 魔法</span>
        <span><kbd>Space</kbd> 一時停止</span><span><kbd>F</kbd> コアに移動</span>
        <span><kbd>B</kbd> 補助施設</span><span><kbd>M</kbd> ミニマップ</span><span><kbd>P</kbd> 3D画面を撮影</span>
      </div><p class="setting-help">準備中は自動保存されます。戦闘中に読み直すと、直前の準備フェーズから再開します。</p>`, action('close', '閉じる', 'button-primary'));
  }

  showCredits() {
    this.showModal('credits', 'クレジット', `
      <p>DUNGEON CORE — ダンジョンの心臓</p>
      <p class="muted">企画・開発　77nnks / Codex<br />3Dレンダリング　Three.js<br />書体　Cinzel（SIL Open Font License 1.1）<br />3Dモデルと効果音　ゲーム内で生成</p>
      <p><a href="https://github.com/77nnks/dungeon-core" target="_blank" rel="noopener">GitHub リポジトリ ${icon('arrow')}</a></p>`,
    action('close', '閉じる', 'button-primary'));
  }

  showPause() {
    this.showModal('pause', '一時停止', '<p>準備フェーズでは進行が自動で保存されます。</p>',
      action('close', '再開', 'button-primary') + action('settings', '設定') + action('help', '遊び方') + action('records', '遠征記録')
      + action('capture', icon('camera') + '撮影') + action('exit', 'タイトルへ'));
  }

  showExit(inBattle: boolean) {
    this.showModal('exit', 'タイトルに戻りますか？',
      `<p>${inBattle ? 'つづきからを選ぶと、直前の準備フェーズから再開します。' : '準備中の進行を保存してタイトルに戻ります。'}</p>`,
    action('close', 'キャンセル') + action('confirm-exit', 'タイトルへ', 'button-primary'));
  }

  showResult(result: Result, canRetry: boolean, best: number) {
    const resultTitle = result.victory ? 'ダンジョン防衛成功' : 'ダンジョンコア崩壊';
    const sub = result.victory ? '勇者を撃破し、地下の心臓を守り抜いた。同じ拠点で深層防衛へ進めます。' : `第${result.wave}波で心臓の鼓動が途絶えた。`;
    this.showModal('result', resultTitle,
      `<p class="result-subtitle">${sub}</p>
      <div class="result-score"><span>最終スコア</span><strong>${formatNumber(result.score)}</strong><small>この難易度の最高記録 ${formatNumber(best)}</small></div>
      ${rows([['到達ウェーブ', waveLabel(result.mode, result.wave)], ['難易度', DIFFICULTIES[result.difficulty].name], ['撃破数', String(result.defeated)],
        ['採掘タイル', String(result.mined)], ['建設数', String(result.built)], ['プレイ時間', time(result.elapsed)], ['マップシード', String(result.seed)]])}`,
      (result.victory ? action('endless', '深層防衛へ進む', 'button-primary') : canRetry ? action('continue', '準備から再挑戦', 'button-primary') : '')
        + action('same-seed', '同じシードで再スタート', canRetry || result.victory ? 'button-sub' : 'button-primary') + action('return-title', 'タイトルへ'),
      false);
  }

  private updateControls(game: Simulation, view: ViewState) {
    const pause = this.get<HTMLButtonElement>('pause-button');
    pause.classList.toggle('is-active', view.paused);
    pause.setAttribute('aria-label', view.paused ? '再開' : '一時停止');
    pause.title = view.paused ? '再開 (Space)' : '一時停止 (Space)';
    this.html('pause-button', icon(view.paused ? 'play' : 'pause'));
    for (const button of this.buttons) {
      const active = button.dataset.action === 'tray' ? button.dataset.value === view.tray : button.dataset.value === view.tool;
      if (button.getAttribute('aria-pressed') !== String(active)) button.setAttribute('aria-pressed', String(active));
    }
    const tray = this.get('action-tray');
    if (this.trayKey !== view.tray) {
      tray.hidden = view.tray === null;
      this.trayKey = view.tray;
      if (view.tray === 'summon') {
        tray.innerHTML = `<div class="tray-heading">${icon('summon')} 魔物の召喚 <span id="tray-meta"></span></div>
          <div class="tray-grid">${Object.entries(MONSTERS).map(([kind, model]) => `<button type="button" data-action="summon" data-value="${kind}"
            style="--item-color:${model.color}" title="${model.description} · HP ${model.hp}" class="tray-item">${icon(kind === 'slime' ? 'slime' : 'summon')}
            <span><strong>${model.name}</strong><small>${model.description}</small></span><b>${model.cost}</b></button>`).join('')}</div>`;
      } else if (view.tray === 'magic') {
        tray.innerHTML = `<div class="tray-heading">${icon('magic')} 特殊魔法 <span>効果の中心をクリック</span></div>
          <div class="tray-grid">${Object.entries(SPELLS).map(([kind, spell]) => `<button type="button" data-action="tool" data-value="${kind}"
            style="--item-color:${spell.color}" title="${spell.description}" class="tray-item">${icon(kind as Icon)}
            <span><strong>${spell.name}</strong><small id="spell-${kind}"></small></span><b id="spell-${kind}-cost"></b></button>`).join('')}</div>`;
      } else if (view.tray === 'facilities') {
        tray.innerHTML = `<div class="tray-heading">${icon('facilities')} 補助施設 <span>GOLD</span></div>
          <div class="tray-grid">${SUPPORT_BUILDINGS.map(kind => {
            const facility = BUILDINGS[kind];
            return `<button type="button" class="tray-item" data-action="tool" data-value="${kind}" aria-pressed="false" style="--item-color:${facility.color}">
              ${icon(kind)}<span><strong>${facility.name}</strong><small>${kind === 'training' ? '周囲の魔物を強化' : '近くの負傷した魔物を治療'}</small></span><b>${facility.cost}</b></button>`;
          }).join('')}</div>`;
      }
    }
    if (view.tray === 'summon') {
      this.text('tray-meta', game.capacity ? `魔物 ${game.state.monsters.length} / ${game.capacity}　·　MANA` : '召喚室を建設してください');
    } else if (view.tray === 'magic') {
      this.text('spell-burst', game.state.spells.burst > 0 ? `再使用まで ${Math.ceil(game.state.spells.burst)}秒` : '範囲ダメージ · X');
      this.text('spell-regen', game.state.spells.regen > 0 ? `再使用まで ${Math.ceil(game.state.spells.regen)}秒` : '味方を回復 · C');
      this.text('spell-burst-cost', String(game.spellCost('burst')));
      this.text('spell-regen-cost', String(game.spellCost('regen')));
    } else if (view.tray === 'facilities') {
      for (const button of tray.querySelectorAll<HTMLButtonElement>('button[data-action="tool"]')) {
        button.setAttribute('aria-pressed', String(button.dataset.value === view.tool));
      }
    }
  }

  private updateWave(game: Simulation, paused: boolean) {
    const current = game.waveNumber;
    const wave = game.wave;
    const battle = game.phase === 'defense';
    const ready = game.phase === 'preparation';
    const pending = ready && game.state.pendingBoon;
    const deep = game.state.mode === 'endless';
    const key = `${game.phase}:${current}:${deep}`;
    if (this.waveKey !== key) {
      this.waveKey = key;
      this.text('header-mode', deep ? 'DEPTH' : 'WAVE');
      this.html('header-wave', deep ? two(current) : `${two(current)}<span>/${WAVES.length}</span>`);
      this.text('wave-index', 'WAVE ' + two(current));
      this.text('difficulty-badge', (deep ? '深層防衛 · ' : '') + DIFFICULTIES[game.state.difficulty].name);
      this.text('wave-name', wave.name);
      this.text('wave-hint', wave.hint);
      this.text('phase-label', battle ? '防衛中' : ready ? '準備中' : '終了');
      this.get('phase-label').classList.toggle('is-battle', battle);
      const groups = new Map<string, number>();
      for (const kind of wave.roster) {
        const name = kind === 'captain' ? '重装隊長' : ENEMIES[kind].name;
        groups.set(name, (groups.get(name) ?? 0) + 1);
      }
      this.html('wave-roster', [...groups].map(([name, count]) => `<span>${name}<b>×${count}</b></span>`).join(''));
      this.get('wave-reward').hidden = !ready;
      this.get('wave-roster').hidden = !ready;
    }
    this.get('start-wave').hidden = !ready || pending;
    this.get('claim-boon').hidden = !pending;
    this.get<HTMLButtonElement>('claim-boon').disabled = paused;
    this.get<HTMLButtonElement>('start-wave').disabled = paused;
    this.get('carried-boons').hidden = !game.state.boons.length;
    this.text('boon-count', `獲得した刻印 ${game.state.boons.length}`);
    this.html('boon-list', game.state.boons.map(boon => `<li title="${BOONS[boon].description}">${icon(BOONS[boon].icon)} ${BOONS[boon].name}</li>`).join(''));
    if (battle) {
      this.text('wave-hint', `残り ${game.enemyCount} / ${wave.roster.length} 体${game.enemies.some(enemy => enemy.kind === 'hero') ? ' · 勇者が侵入' : ''}`);
    } else if (ready) {
      const reserve = game.state.remainingYield > 0 ? `生成 ${Math.ceil(game.state.remainingYield)}秒` : '生成休止中';
      this.html('wave-reward', `<span>報酬</span><span>${icon('gold')}${wave.gold}</span><span>${icon('mana')}${wave.mana}</span><small title="準備中に資源が生成される残り時間">${reserve}</small>`);
    }
  }

  private updateInspector(game: Simulation, view: ViewState) {
    const active = view.tool;
    const node = this.get('inspector');
    if (active !== 'inspect') {
      const key = `tool:${active}:${game.state.boons.length}`;
      if (this.inspectorKey === key) return;
      this.inspectorKey = key;
      this.text('inspect-heading', '使用中のツール');
      let detail: string;
      let label: string;
      if (isBuildingKind(active)) {
        const building = BUILDINGS[active];
        detail = building.description;
        label = `${building.type} · ${building.cost} GOLD`;
      } else if (active === 'burst' || active === 'regen') {
        const spell = SPELLS[active];
        detail = spell.description;
        label = `${game.spellCost(active)} MANA · 再使用 ${Number(game.spellCooldown(active).toFixed(1))}秒`;
      } else {
        label = active === 'mine' ? '開拓' : '魔物の指示';
        detail = active === 'mine' ? '床に接した岩盤や鉱脈をクリックして掘ります。近道候補はミニマップに表示されます。' : '味方が集まる床を指定します。魔物は周辺で敵を見つけると迎撃します。';
      }
      node.innerHTML = `<p class="object-label">${label}</p><h2>${icon(active)}${toolName(active)}</h2><p>${detail}</p><p class="tool-feedback" id="tool-feedback">マップ上でタイルを選択</p>`;
      return;
    }

    this.text('inspect-heading', '選択中');
    const unit = view.unit === null ? undefined : game.state.monsters.find(actor => actor.id === view.unit)
      ?? game.enemies.find(actor => actor.id === view.unit);
    if (unit) {
      const stats = unit.team === 'monster' ? MONSTERS[unit.kind] : ENEMIES[unit.kind];
      if (this.inspectorKey !== 'actor:' + unit.id) {
        this.inspectorKey = 'actor:' + unit.id;
        node.innerHTML = `<p class="object-label">${unit.team === 'monster' ? '味方' : '冒険者'}</p>
          <h2>${icon(unit.team === 'monster' ? 'summon' : 'swords')}${unitName(unit)}</h2>
          <div class="detail-health" id="detail-health"></div>
          <progress id="detail-bar" class="health" aria-label="ユニットのHP" max="${unit.maxHp}"></progress>
          ${rows([['攻撃', '<span id="actor-damage"></span>'], ['攻撃間隔', `${stats.interval}秒`],
            ['射程', String(stats.reach)], ['移動', String(stats.speed)]])}`;
      }
      this.text('detail-health', `${Math.ceil(unit.hp)} / ${unit.maxHp} HP`);
      this.text('actor-damage', String(unit.team === 'monster' ? game.monsterDamage(unit) : unit.damage));
      this.get<HTMLProgressElement>('detail-bar').value = unit.hp;
      return;
    }

    const cell = view.selected;
    if (cell === null) {
      if (this.inspectorKey === 'empty') return;
      this.inspectorKey = 'empty';
      node.innerHTML = '<p>タイル、施設、魔物を選ぶと詳細を表示します。</p>';
      return;
    }
    const at = pointAt(cell);
    const tile = game.state.map[cell];
    const building = game.buildingAt(cell);
    const key = `tile:${cell}:${tile}:${building?.level}:${game.state.boons.length}`;
    if (this.inspectorKey !== key) {
      this.inspectorKey = key;
      const label = `${String(at.x + 1).padStart(2, '0')} / ${String(at.z + 1).padStart(2, '0')}`;
      if (building) {
        const data = BUILDINGS[building.kind];
        const level = building.level;
        const upgrade = level < RULES.maxBuildingLevel ? action('upgrade',
          `強化 <span> ${buildingUpgradeCost(building.kind, level)} GOLD</span>`, 'button-sub upgrade-button') : '<p class="muted">最大レベル</p>';
        const metrics: [string, string][] = 'damage' in data ? [['攻撃力', String(game.buildingDamage(building))], ['再使用', `${data.interval}秒`]]
          : 'yieldRate' in data ? [['生成量', `${game.buildingYield(building).toFixed(1)} / 秒`]]
            : 'bonus' in data ? [['攻撃力', `+${Math.round(data.bonus * buildingLevelFactor(level) * 100)}%`], ['効果範囲', String(data.reach)]]
              : 'heal' in data ? [['回復量', `${Math.round(data.heal * buildingLevelFactor(level))} HP`], ['再使用', `${data.interval}秒`], ['効果範囲', String(data.reach)]]
                : [['編成枠', `${data.slots + (level - 1) * 2}体`]];
        node.innerHTML = `<p class="object-label">${label} · Lv. ${level}</p><h2>${icon(building.kind)}${data.name}</h2><p>${data.description}</p>
          ${rows(metrics)}${upgrade}`;
      } else {
        const details = terrainInfo[tile];
        const reward = game.miningReward(tile);
        node.innerHTML = `<p class="object-label">${label}</p><h2>${icon(details.icon)}${details.name}</h2>
          ${tile === 'core' ? `<div class="detail-health" id="detail-health"></div><progress id="detail-bar" class="health" aria-label="コアのHP" max="${RULES.coreHp}"></progress>` : ''}
          <p>${reward ? `採掘すると${tile === 'gold' ? 'ゴールド' : 'マナ'}を ${reward} 獲得します。` : details.text}</p>`;
      }
    }
    if (tile === 'core') {
      this.text('detail-health', `${Math.ceil(game.state.coreHp)} / ${RULES.coreHp} HP`);
      this.get<HTMLProgressElement>('detail-bar').value = game.state.coreHp;
    }
  }

  private updateGuide(game: Simulation) {
    const state = game.state;
    const hide = game.waveNumber > 1 || game.phase !== 'preparation';
    this.get('guide-panel').hidden = hide;
    this.guideCell = null;
    if (hide) return;
    const step = !state.stats.mined ? 0 : game.capacity === 0 ? 1 : state.monsters.length === 0 ? 2
      : state.buildings.some(building => building.kind === 'turret') ? 4 : 3;
    const pads = step === 1 ? [cellAt(10, 13), cellAt(10, 14), cellAt(11, 14)]
      : step === 3 ? [game.route.at(-3), game.route.at(-4), game.route.at(-2)] : [];
    const target = pads.find(cell => cell !== undefined && state.map[cell] === 'floor' && !game.buildingAt(cell));
    this.guideCell = step === 0 ? FIRST_GOLD : target ?? null;
    const guideKey = step + ':' + this.guideCell;
    if (guideKey === this.guideKey) return;
    this.guideKey = guideKey;
    const guides = [
      ['金鉱脈を掘る', '採掘ツールを選び、コアの近くで金色に光る岩をクリック。', 'tool', 'mine', '採掘を選択'],
      ['召喚室を建てる', '召喚室を選び、印の床かコア周辺の空いた床をクリック。', 'tool', 'altar', '召喚室を選択'],
      ['魔物を呼ぶ', '召喚メニューから魔物を選択。待機地点へ自動で移動します。', 'tray', 'summon', '召喚メニュー'],
      ['魔力砲台を置く', '印の床か、敵が通る矢印のそばに砲台を置きましょう。', 'tool', 'turret', '魔力砲台を選択'],
      ['迎撃に備える', '右の「ウェーブ開始」で最初の冒険者を呼び込めます。', '', '', ''],
    ];
    const [heading, copy, name, value, call] = guides[step];
    if (target !== undefined) this.html('label-placement', icon(value === 'altar' ? 'altar' : 'turret') + (step === 1 ? ' 召喚室の候補' : ' 砲台の候補'));
    this.text('guide-step', step < 4 ? `${step + 1} / 4` : '完了');
    this.html('guide-body', `<h3>${heading}</h3><p>${copy}</p>${name
      ? `<button type="button" class="text-action" data-action="${name}" data-value="${value}">${call} ${icon('arrow')}</button>` : ''}`);
  }

  private get<E extends HTMLElement = HTMLElement>(id: string) {
    // Modal and inspector children are replaced when their content changes.
    let node = this.refs.get(id);
    if (!node?.isConnected) {
      node = this.root.querySelector<HTMLElement>('#' + id)!;
      this.refs.set(id, node);
    }
    return node as E;
  }

  private text(id: string, content: string) {
    const node = this.get(id);
    if (node.textContent !== content) node.textContent = content;
  }

  private html(id: string, content: string) {
    const node = this.get(id);
    if (node.innerHTML !== content) node.innerHTML = content;
  }
}
