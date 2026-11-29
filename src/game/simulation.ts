import {
  BOONS, BUILDINGS, DEFAULT_DIFFICULTY, DIFFICULTIES, ENEMIES, MONSTERS, RULES, SPELLS, WAVES,
  buildingLevelFactor, buildingUpgradeCost, isPermanentBoon,
} from '../config';
import type { Boon, BuildingKind, Difficulty, EnemyKind, ExpeditionMode, MonsterKind, PermanentBoon, SpellKind, Tool, Wave } from '../config';
import {
  CORE_CELL, CORE_POINT, DEFAULT_GUARD, GATE_CELL, GATE_POINT, NEIGHBORS,
  cellAt, distanceField, distanceSquared, generateMap, isCell, isOpen, pointAt, stepToward, traceRoute, visibleThrough,
} from '../world/map';
import type { Point, Terrain } from '../world/map';
import { boonOffer, waveFor } from './expedition';

export type Phase = 'preparation' | 'defense' | 'victory' | 'defeat';
export type Check = { ok: true } | { ok: false; message: string };
const allowed: Check = { ok: true };
const denied = (message: string): Check => ({ ok: false, message });

export interface Building {
  cell: number;
  kind: BuildingKind;
  level: number;
  cooldown: number;
}

interface UnitBody extends Point {
  id: number;
  cell: number;
  nextCell: number | null;
  hp: number;
  maxHp: number;
  cooldown: number;
}
export type Monster = UnitBody & { team: 'monster'; kind: MonsterKind };
export type Enemy = UnitBody & { team: 'enemy'; kind: EnemyKind; elite: boolean; bounty: number; damage: number; slow: number };
export type Unit = Monster | Enemy;

export interface Statistics {
  defeated: number;
  mined: number;
  built: number;
  elapsed: number;
}

export interface Checkpoint {
  seed: number;
  difficulty: Difficulty;
  mode: ExpeditionMode;
  boons: PermanentBoon[];
  pendingBoon: boolean;
  map: Terrain[];
  buildings: Building[];
  monsters: Monster[];
  gold: number;
  mana: number;
  coreHp: number;
  guard: number;
  wave: number;
  nextUnitId: number;
  remainingYield: number;
  spells: Record<SpellKind, number>;
  stats: Statistics;
}

export type GameEvent =
  | { type: 'mine'; cell: number; terrain: Terrain; amount: number }
  | { type: 'build' | 'upgrade'; cell: number; kind: BuildingKind; level: number }
  | { type: 'summon'; at: Point; kind: MonsterKind }
  | { type: 'guard'; at: Point }
  | { type: 'hit'; from: Point; at: Point; amount: number; style: 'melee' | 'bolt' | 'arrow' | 'trap'; color: string; attacker?: number }
  | { type: 'area'; at: Point; style: SpellKind | 'flame'; radius: number; color: string }
  | { type: 'fall'; at: Point; team: Unit['team']; name: string; gold: number; color: string }
  | { type: 'wave-start'; wave: number }
  | { type: 'wave-clear'; wave: number; gold: number; mana: number }
  | { type: 'boon'; boon: Boon }
  | { type: 'endless' }
  | { type: 'result'; victory: boolean };

export function unitName(unit: Unit) {
  if (unit.team === 'monster') return MONSTERS[unit.kind].name;
  return unit.elite ? '重装隊長' : ENEMIES[unit.kind].name;
}

export const unitCell = (unit: Unit) => cellAt(Math.round(unit.x), Math.round(unit.z));
const where = ({ x, z }: Point): Point => ({ x, z });

export function newCheckpoint(seed: number, difficulty: Difficulty = DEFAULT_DIFFICULTY): Checkpoint {
  const { gold, mana } = DIFFICULTIES[difficulty];
  const map = generateMap(seed);
  const route = traceRoute(distanceField(map, CORE_CELL), GATE_CELL);
  return {
    seed, difficulty, mode: 'campaign', boons: [], pendingBoon: false,
    map, buildings: [], monsters: [], gold, mana,
    coreHp: RULES.coreHp, guard: route.at(-3) ?? DEFAULT_GUARD, wave: 0, nextUnitId: 1,
    remainingYield: RULES.preparationYieldSeconds, spells: { burst: 0, regen: 0 },
    stats: { defeated: 0, mined: 0, built: 0, elapsed: 0 },
  };
}

export function outcomeScore(state: Checkpoint) {
  const score = state.wave * 1000 + state.stats.defeated * 30 + state.stats.mined * 8
    + state.stats.built * 15 + Math.ceil(state.coreHp) * 2;
  return Math.min(Number.MAX_SAFE_INTEGER, Math.round(score * DIFFICULTIES[state.difficulty].score));
}

export class Simulation {
  phase: Phase;
  readonly enemies: Enemy[] = [];
  mapRevision = 0;
  private events: GameEvent[] = [];
  private fields = new Map<number, Int16Array>();
  private readonly occupied: Map<number, Building>;
  private routeCells: number[] | undefined;
  private shortcutCells: number[] | undefined;
  private waveCache: { number: number; data: Wave } | undefined;
  private incoming = 0;
  private spawnTimer = 0;

  constructor(readonly state: Checkpoint) {
    this.occupied = new Map(state.buildings.map(building => [building.cell, building]));
    this.phase = state.mode === 'campaign' && state.wave === WAVES.length ? 'victory' : 'preparation';
  }

  get wave() {
    const number = this.waveNumber;
    if (this.waveCache?.number !== number) this.waveCache = { number, data: waveFor(this.state.seed, number) };
    return this.waveCache.data;
  }

  get waveNumber() {
    return this.phase === 'preparation' ? this.state.wave + 1 : this.state.wave;
  }

  get clearedWaves() {
    return this.phase === 'defense' || this.phase === 'defeat' ? this.state.wave - 1 : this.state.wave;
  }

  get boonChoices(): readonly Boon[] {
    return this.state.pendingBoon ? boonOffer(this.state.seed, this.state.wave, this.state.boons) : [];
  }

  get route(): readonly number[] {
    return this.routeCells ??= traceRoute(this.field(CORE_CELL), GATE_CELL);
  }

  get miningShortcuts(): readonly number[] {
    return this.shortcutCells ??= [...this.state.map.keys()].filter(cell => this.miningRouteGain(cell) > 0);
  }

  miningRouteGain(cell: number) {
    if (!isCell(cell) || isOpen(this.state.map[cell])) return 0;
    const toCore = this.field(CORE_CELL);
    const distance = toCore[GATE_CELL];
    const fromGate = this.field(GATE_CELL);
    let gain = 0;
    // A shorter route through the wall must enter and leave it by open neighbors.
    for (const entry of NEIGHBORS[cell]) {
      if (fromGate[entry] < 0) continue;
      for (const exit of NEIGHBORS[cell]) {
        if (exit !== entry && toCore[exit] >= 0) {
          gain = Math.max(gain, distance - fromGate[entry] - 2 - toCore[exit]);
        }
      }
    }
    return gain;
  }

  get enemyCount() {
    const pending = this.phase === 'defense' ? this.wave.roster.length - this.incoming : 0;
    return this.enemies.length + pending;
  }

  get capacity() {
    const slots = this.state.buildings.reduce((total, building) =>
      total + (building.kind === 'altar' ? BUILDINGS.altar.slots + (building.level - 1) * 2 : 0), 0);
    return Math.min(slots, RULES.monsterLimit);
  }

  get income() {
    let gold = 0;
    let mana = RULES.manaPerSecond * this.boonFactor('current');
    for (const building of this.state.buildings) {
      if (building.kind === 'vault') gold += this.buildingYield(building);
      if (building.kind === 'well') mana += this.buildingYield(building);
    }
    return { gold, mana };
  }

  takeEvents() {
    const events = this.events;
    this.events = [];
    return events;
  }

  buildingAt(cell: number) {
    return this.occupied.get(cell);
  }

  isExposed(cell: number) {
    return isCell(cell) && NEIGHBORS[cell].some(other => isOpen(this.state.map[other]));
  }

  miningReward(terrain: Terrain) {
    const base = terrain === 'gold' ? RULES.goldVein : terrain === 'mana' ? RULES.manaVein : 0;
    return Math.round(base * this.boonFactor('vein'));
  }

  buildingYield(building: Building) {
    const data = BUILDINGS[building.kind];
    return 'yieldRate' in data ? data.yieldRate * buildingLevelFactor(building.level) * this.boonFactor('current') : 0;
  }

  spellCost(kind: SpellKind) {
    return Math.round(SPELLS[kind].cost * this.boonFactor('ritual'));
  }

  spellCooldown(kind: SpellKind) {
    return SPELLS[kind].cooldown * this.boonFactor('ritual');
  }

  buildingDamage(building: Building) {
    const data = BUILDINGS[building.kind];
    return 'damage' in data ? Math.round(data.damage * buildingLevelFactor(building.level) * this.boonFactor('forge')) : 0;
  }

  monsterDamage(monster: Monster) {
    let training = 0;
    for (const building of this.state.buildings) {
      if (building.kind !== 'training') continue;
      const bonus = BUILDINGS.training.bonus * buildingLevelFactor(building.level);
      if (bonus > training && this.inRange(pointAt(building.cell), monster, BUILDINGS.training.reach)) training = bonus;
    }
    return Math.round(MONSTERS[monster.kind].damage * this.boonFactor('pack') * (1 + training));
  }

  private boonFactor(boon: PermanentBoon) {
    return this.state.boons.includes(boon) ? BOONS[boon].multiplier : 1;
  }

  private get active() {
    return this.phase === 'preparation' || this.phase === 'defense';
  }

  private hasFunds(type: 'gold' | 'mana', cost: number): Check {
    if (Math.floor(this.state[type]) >= cost) return allowed;
    const name = type === 'gold' ? 'ゴールド' : 'マナ';
    return denied(`${name}が不足しています。あと${Math.ceil(cost - this.state[type])}必要です。`);
  }

  checkTool(tool: Tool, cell: number): Check {
    if (!isCell(cell)) return denied('ダンジョン内のタイルを選んでください。');
    if (tool === 'inspect') return allowed;
    if (!this.active) return denied('この遠征は終了しました。');
    const terrain = this.state.map[cell];
    if (tool === 'mine') {
      if (isOpen(terrain)) return denied('岩盤か鉱脈を選んでください。');
      return this.isExposed(cell) ? allowed : denied('開拓済みの床に隣接する場所を選んでください。');
    }
    if (tool === 'guard') return terrain === 'floor' ? allowed : denied('待機地点には床を選んでください。');
    if (tool === 'burst' || tool === 'regen') return this.checkSpell(tool, cell);
    if (terrain !== 'floor') return denied('建設には開拓済みの床が必要です。');
    if (this.occupied.has(cell)) return denied('すでに施設があります。');
    return this.hasFunds('gold', BUILDINGS[tool].cost);
  }

  useTool(tool: Tool, cell: number): Check {
    const check = this.checkTool(tool, cell);
    if (!check.ok || tool === 'inspect') return check;
    if (tool === 'mine') {
      const terrain = this.state.map[cell];
      const amount = this.miningReward(terrain);
      if (terrain === 'gold' || terrain === 'mana') this.state[terrain] += amount;
      this.state.map[cell] = 'floor';
      this.state.stats.mined += 1;
      this.mapRevision += 1;
      this.fields.clear();
      this.routeCells = undefined;
      this.shortcutCells = undefined;
      this.events.push({ type: 'mine', cell, terrain, amount });
    } else if (tool === 'guard') {
      this.state.guard = cell;
      this.events.push({ type: 'guard', at: pointAt(cell) });
    } else if (tool === 'burst' || tool === 'regen') {
      this.cast(tool, pointAt(cell));
    } else {
      const building = { cell, kind: tool, level: 1, cooldown: 0 };
      this.state.gold -= BUILDINGS[tool].cost;
      this.state.buildings.push(building);
      this.occupied.set(cell, building);
      this.state.stats.built += 1;
      this.events.push({ type: 'build', cell, kind: tool, level: 1 });
    }
    return allowed;
  }

  upgrade(cell: number): Check {
    const building = this.occupied.get(cell);
    if (!this.active || !building) return denied('強化できる施設を選んでください。');
    if (building.level >= RULES.maxBuildingLevel) return denied('最大レベルです。');
    const cost = buildingUpgradeCost(building.kind, building.level);
    const check = this.hasFunds('gold', cost);
    if (!check.ok) return check;
    this.state.gold -= cost;
    building.level += 1;
    this.events.push({ type: 'upgrade', cell, kind: building.kind, level: building.level });
    return allowed;
  }

  checkSummon(kind: MonsterKind): Check {
    if (!this.active) return denied('この遠征は終了しました。');
    if (this.capacity === 0) return denied('召喚室を建ててください。');
    if (this.state.monsters.length >= this.capacity) return denied('編成枠がいっぱいです。召喚室を増設または強化できます。');
    return this.hasFunds('mana', MONSTERS[kind].cost);
  }

  summon(kind: MonsterKind): Check {
    const check = this.checkSummon(kind);
    if (!check.ok) return check;
    const field = this.field(this.state.guard);
    let origin = CORE_CELL;
    let distance = Infinity;
    for (const building of this.state.buildings) {
      if (building.kind === 'altar' && field[building.cell] >= 0 && field[building.cell] < distance) {
        origin = building.cell;
        distance = field[origin];
      }
    }
    const stats = MONSTERS[kind];
    this.state.mana -= stats.cost;
    this.state.monsters.push({ ...this.body(origin, stats.hp), team: 'monster', kind });
    this.events.push({ type: 'summon', at: pointAt(origin), kind });
    return allowed;
  }

  startWave(): Check {
    if (this.phase !== 'preparation') return denied('準備フェーズでウェーブを開始できます。');
    if (this.state.pendingBoon) return denied('前のウェーブの報酬を選んでください。');
    this.state.wave += 1;
    this.phase = 'defense';
    this.incoming = 0;
    this.spawnTimer = 0.55;
    this.events.push({ type: 'wave-start', wave: this.state.wave });
    return allowed;
  }

  chooseBoon(boon: Boon): Check {
    if (this.phase !== 'preparation' || !this.boonChoices.includes(boon)) return denied('表示中の報酬から選んでください。');
    if (isPermanentBoon(boon)) {
      this.state.boons.push(boon);
    } else if (boon === 'renewal') {
      this.state.coreHp = Math.min(RULES.coreHp, this.state.coreHp + BOONS.renewal.amount);
      this.state.mana += BOONS.renewal.mana;
    } else {
      this.state[boon] += BOONS[boon].amount;
    }
    this.state.pendingBoon = false;
    this.events.push({ type: 'boon', boon });
    return allowed;
  }

  enterEndless(): Check {
    if (this.phase !== 'victory' || this.state.mode !== 'campaign') return denied('勇者を倒すと深層防衛に進めます。');
    this.state.mode = 'endless';
    this.prepareNextWave();
    this.events.push({ type: 'endless' });
    return allowed;
  }

  step(dt: number) {
    if (!this.active) return;
    this.state.stats.elapsed += dt;
    const generateFor = this.phase === 'defense' ? dt : Math.min(this.state.remainingYield, dt);
    const { gold, mana } = this.income;
    this.state.gold += gold * generateFor;
    this.state.mana += mana * generateFor;
    if (this.phase === 'preparation') this.state.remainingYield = Math.max(0, this.state.remainingYield - dt);
    for (const kind of ['burst', 'regen'] as const) this.state.spells[kind] = Math.max(0, this.state.spells[kind] - dt);
    if (this.phase === 'defense') this.spawnNext(dt);
    for (const monster of this.state.monsters) this.actMonster(monster, dt);
    for (const building of this.state.buildings) {
      building.cooldown = Math.max(0, building.cooldown - dt);
      if (building.cooldown > 0) continue;
      if (building.kind === 'infirmary') this.treat(building);
      else if (this.phase === 'defense') this.defend(building);
    }
    if (this.phase === 'preparation') return;

    for (const enemy of this.enemies) {
      if (this.state.coreHp <= 0) break;
      this.actEnemy(enemy, dt);
    }
    this.clearDead();
    if (this.state.coreHp <= 0) {
      this.phase = 'defeat';
      this.events.push({ type: 'result', victory: false });
    } else if (this.enemyCount === 0) {
      this.finishWave();
    }
  }

  private finishWave() {
    const { gold, mana } = this.wave;
    this.state.gold += gold;
    this.state.mana += mana;
    this.events.push({ type: 'wave-clear', wave: this.state.wave, gold, mana });
    if (this.state.mode === 'campaign' && this.state.wave === WAVES.length) {
      this.phase = 'victory';
      this.state.pendingBoon = false;
      this.events.push({ type: 'result', victory: true });
      return;
    }
    this.prepareNextWave();
  }

  private prepareNextWave() {
    this.state.coreHp = Math.min(RULES.coreHp, this.state.coreHp + DIFFICULTIES[this.state.difficulty].recovery);
    for (const monster of this.state.monsters) {
      monster.hp = Math.min(monster.maxHp, monster.hp + Math.ceil(monster.maxHp * RULES.monsterRecovery));
    }
    this.state.remainingYield = RULES.preparationYieldSeconds;
    this.state.pendingBoon = true;
    this.phase = 'preparation';
  }

  private checkSpell(kind: SpellKind, cell: number): Check {
    if (!isOpen(this.state.map[cell])) return denied('効果の中心に開拓済みのタイルを選んでください。');
    const cooldown = Math.ceil(this.state.spells[kind]);
    if (cooldown > 0) return denied(`再使用まで${cooldown}秒です。`);
    const check = this.hasFunds('mana', this.spellCost(kind));
    if (!check.ok) return check;
    if (!this.spellTargets(kind, pointAt(cell)).length) {
      return denied(kind === 'burst' ? '範囲内に冒険者がいません。' : '範囲内に負傷した魔物がいません。');
    }
    return allowed;
  }

  private spellTargets(kind: SpellKind, at: Point) {
    const candidates = kind === 'burst' ? this.enemies : this.state.monsters;
    return candidates.filter(unit => unit.hp > 0 && distanceSquared(unit, at) <= SPELLS[kind].reach ** 2
      && (kind === 'burst' || unit.hp < unit.maxHp));
  }

  private cast(kind: SpellKind, at: Point) {
    const spell = SPELLS[kind];
    this.state.mana -= this.spellCost(kind);
    this.state.spells[kind] = this.spellCooldown(kind);
    this.events.push({ type: 'area', at, style: kind, radius: spell.reach, color: spell.color });
    for (const target of this.spellTargets(kind, at)) {
      if (kind === 'burst') {
        this.hit(target, spell.amount, at, 'trap', spell.color);
      } else if (target.team === 'monster') {
        this.heal(target, spell.amount, at, spell.color);
      }
    }
    this.clearDead();
    if (this.phase === 'defense' && this.enemyCount === 0) this.finishWave();
  }

  private body(cell: number, hp: number): UnitBody {
    return { ...pointAt(cell), id: this.state.nextUnitId++, cell, nextCell: null, hp, maxHp: hp, cooldown: 0 };
  }

  private spawnNext(dt: number) {
    if (this.incoming >= this.wave.roster.length) return;
    this.spawnTimer -= dt;
    if (this.spawnTimer > 0) return;
    const entry = this.wave.roster[this.incoming++];
    const elite = entry === 'captain';
    const kind = elite ? 'paladin' : entry;
    const stats = ENEMIES[kind];
    const wave = this.state.wave;
    const depth = Math.max(0, wave - WAVES.length);
    const difficulty = DIFFICULTIES[this.state.difficulty];
    const hp = Math.round(stats.hp * (1 + (wave - 1) * 0.085) * (1 + depth * 0.08) * difficulty.health * (elite ? 1.9 : 1));
    const damage = Math.round(stats.damage * (1 + (wave - 1) * 0.047) * (1 + depth * 0.055) * difficulty.attack * (elite ? 1.24 : 1));
    this.enemies.push({ ...this.body(GATE_CELL, hp), team: 'enemy', kind, elite, damage, bounty: elite ? 39 : stats.bounty, slow: 0 });
    this.spawnTimer += this.wave.interval;
  }

  private field(target: number) {
    let distances = this.fields.get(target);
    if (!distances) {
      distances = distanceField(this.state.map, target);
      this.fields.set(target, distances);
    }
    return distances;
  }

  private travel(unit: Unit, goal: number, distance: number) {
    if (unit.nextCell === null) {
      const field = this.field(goal);
      if (field[unit.cell] <= 0) return;
      const lower = stepToward(field, unit.cell);
      if (lower === undefined) return;
      unit.nextCell = lower;
    }
    const next = pointAt(unit.nextCell);
    const dx = next.x - unit.x;
    const dz = next.z - unit.z;
    const remaining = Math.hypot(dx, dz);
    if (remaining > distance) {
      unit.x += dx * distance / remaining;
      unit.z += dz * distance / remaining;
      return;
    }
    unit.cell = unit.nextCell;
    unit.nextCell = null;
    unit.x = next.x;
    unit.z = next.z;
  }

  private inRange(from: Point, target: Point, reach: number) {
    return distanceSquared(from, target) <= reach ** 2 && visibleThrough(this.state.map, from, target);
  }

  private nearest<T extends Unit>(from: Point, units: readonly T[], filter: (unit: T) => boolean): T | undefined {
    let best: T | undefined;
    let distance = Infinity;
    for (const unit of units) {
      const gap = distanceSquared(from, unit);
      if (unit.hp > 0 && gap < distance && filter(unit)) {
        best = unit;
        distance = gap;
      }
    }
    return best;
  }

  private actMonster(monster: Monster, dt: number) {
    if (monster.hp <= 0) return;
    monster.cooldown = Math.max(0, monster.cooldown - dt);
    const stats = MONSTERS[monster.kind];
    const guard = pointAt(this.state.guard);
    const candidate = this.nearest(monster, this.enemies, enemy => this.inRange(monster, enemy, stats.reach));
    if (candidate) {
      if (monster.cooldown <= 0) {
        monster.cooldown = stats.interval;
        if (monster.kind === 'slime') candidate.slow = MONSTERS.slime.slowFor;
        this.hit(candidate, this.monsterDamage(monster), monster, monster.kind === 'imp' ? 'bolt' : 'melee', stats.color, monster.id);
      }
      return;
    }
    const intruder = this.nearest(monster, this.enemies, enemy => distanceSquared(enemy, guard) <= RULES.guardRadius ** 2);
    this.travel(monster, intruder ? unitCell(intruder) : this.state.guard, stats.speed * dt);
  }

  private actEnemy(enemy: Enemy, dt: number) {
    if (enemy.hp <= 0) return;
    enemy.cooldown = Math.max(0, enemy.cooldown - dt);
    enemy.slow = Math.max(0, enemy.slow - dt);
    const stats = ENEMIES[enemy.kind];
    const monster = this.nearest(enemy, this.state.monsters, unit => this.inRange(enemy, unit, stats.reach));
    if (monster || this.inRange(enemy, CORE_POINT, stats.reach)) {
      if (enemy.cooldown > 0) return;
      enemy.cooldown = stats.interval;
      const style = enemy.kind === 'archer' ? 'arrow' : enemy.kind === 'mage' ? 'bolt' : 'melee';
      if (monster) {
        this.hit(monster, enemy.damage, enemy, style, stats.color, enemy.id);
      } else {
        const damage = Math.round(enemy.damage * this.boonFactor('bulwark'));
        this.state.coreHp = Math.max(0, this.state.coreHp - damage);
        this.events.push({ type: 'hit', from: where(enemy), at: CORE_POINT, amount: damage, style, color: stats.color, attacker: enemy.id });
      }
      return;
    }
    this.travel(enemy, CORE_CELL, stats.speed * dt * (enemy.slow > 0 ? MONSTERS.slime.speedFactor : 1));
  }

  private defend(building: Building) {
    const data = BUILDINGS[building.kind];
    if (!('damage' in data)) return;
    const at = pointAt(building.cell);
    const turret = building.kind === 'turret';
    const trigger = turret ? data.reach : 0.52;
    const target = this.nearest(at, this.enemies, enemy => this.inRange(at, enemy, trigger));
    if (!target) return;
    building.cooldown = data.interval;
    const damage = this.buildingDamage(building);
    if (building.kind === 'flame') {
      this.events.push({ type: 'area', at, style: 'flame', radius: data.reach, color: data.color });
      for (const enemy of this.enemies) {
        if (enemy.hp > 0 && this.inRange(at, enemy, data.reach)) this.hit(enemy, damage, at, 'trap', data.color);
      }
    } else {
      this.hit(target, damage, at, turret ? 'bolt' : 'trap', data.color);
    }
  }

  private treat(building: Building) {
    const data = BUILDINGS.infirmary;
    const at = pointAt(building.cell);
    let target: Monster | undefined;
    let lowest = 1;
    for (const monster of this.state.monsters) {
      const ratio = monster.hp / monster.maxHp;
      if (ratio > 0 && ratio < lowest && this.inRange(at, monster, data.reach)) {
        lowest = ratio;
        target = monster;
      }
    }
    if (!target) return;
    building.cooldown = data.interval;
    this.heal(target, Math.round(data.heal * buildingLevelFactor(building.level)), at, data.color);
  }

  private heal(target: Monster, healing: number, from: Point, color: string) {
    const amount = Math.min(target.maxHp - target.hp, healing);
    target.hp += amount;
    this.events.push({ type: 'hit', at: where(target), from: where(from), amount: -amount, style: 'trap', color });
  }

  private hit(target: Unit, amount: number, from: Point, style: 'bolt' | 'melee' | 'arrow' | 'trap', color: string, attacker?: number) {
    target.hp = Math.max(0, target.hp - amount);
    this.events.push({ type: 'hit', from: where(from), at: where(target), amount, style, color, attacker });
  }

  private clearDead() {
    for (let i = this.enemies.length - 1; i >= 0; i -= 1) {
      const enemy = this.enemies[i];
      if (enemy.hp > 0) continue;
      this.state.gold += enemy.bounty;
      this.state.stats.defeated += 1;
      this.events.push({ type: 'fall', at: where(enemy), team: enemy.team, name: unitName(enemy), gold: enemy.bounty, color: ENEMIES[enemy.kind].color });
      this.enemies.splice(i, 1);
    }
    for (let i = this.state.monsters.length - 1; i >= 0; i -= 1) {
      const monster = this.state.monsters[i];
      if (monster.hp > 0) continue;
      this.events.push({ type: 'fall', at: where(monster), team: monster.team, name: unitName(monster), gold: 0, color: MONSTERS[monster.kind].color });
      this.state.monsters.splice(i, 1);
    }
  }
}

export { GATE_POINT };
