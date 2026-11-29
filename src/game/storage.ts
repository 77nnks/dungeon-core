import { BUILDINGS, DEFAULT_DIFFICULTY, RULES, SPELLS, WAVES, isBoon, isBuildingKind, isDifficulty, isMonsterKind, isPermanentBoon } from '../config';
import type { Difficulty, ExpeditionMode } from '../config';
import { AREA, CORE_CELL, GATE_CELL, NEIGHBORS, distanceField, isCell, isOpen, pointAt } from '../world/map';
import type { Terrain } from '../world/map';
import { ACHIEVEMENTS, achieved } from './expedition';
import type { Achievement } from './expedition';
import type { Building, Checkpoint, Monster, Statistics } from './simulation';

export type Quality = 'low' | 'medium' | 'high';
export type Speed = 1 | 2 | 3;
export interface Settings { volume: number; muted: boolean; ambience: boolean; quality: Quality; speed: Speed }
export interface Result extends Statistics {
  victory: boolean;
  wave: number;
  seed: number;
  score: number;
  difficulty: Difficulty;
  mode: ExpeditionMode;
}
export interface Archive { last: Result; records: Result[] }
type Read<T> = { status: 'valid'; data: T } | { status: 'none' | 'invalid' | 'unavailable' };

export const DEFAULT_SETTINGS: Settings = { volume: 0.62, muted: false, ambience: true, quality: 'high', speed: 1 };
export const STORAGE_KEYS = {
  checkpoint: 'dungeon-core:checkpoint', settings: 'dungeon-core:settings',
  archive: 'dungeon-core:archive', achievements: 'dungeon-core:achievements',
} as const;
export const SAVE_VERSION = 2;
const maxCount = Number.MAX_SAFE_INTEGER;
const terrain = new Set(['rock', 'gold', 'mana', 'floor', 'core', 'gate']);
const dictionary = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const bounded = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const integer = (value: unknown, min: number, max: number): value is number =>
  bounded(value, min, max) && Number.isInteger(value);

function isStatistics(value: unknown): value is Statistics {
  return dictionary(value) && integer(value.defeated, 0, maxCount) && integer(value.mined, 0, AREA)
    && integer(value.built, 0, AREA) && bounded(value.elapsed, 0, maxCount);
}

function isBuilding(value: unknown): value is Building {
  return dictionary(value) && isCell(value.cell) && typeof value.kind === 'string' && isBuildingKind(value.kind)
    && integer(value.level, 1, RULES.maxBuildingLevel) && bounded(value.cooldown, 0, 120);
}

function isMonster(value: unknown, map: readonly Terrain[]): value is Monster {
  if (!dictionary(value) || value.team !== 'monster' || typeof value.kind !== 'string' || !isMonsterKind(value.kind)
    || !integer(value.id, 1, maxCount - 1) || !isCell(value.cell) || !isOpen(map[value.cell])
    || !bounded(value.maxHp, 1, 1000000) || !bounded(value.hp, 1, value.maxHp)
    || !bounded(value.cooldown, 0, 120)) return false;

  const from = pointAt(value.cell);
  if (value.nextCell === null) return value.x === from.x && value.z === from.z;
  if (!isCell(value.nextCell) || !NEIGHBORS[value.cell].includes(value.nextCell) || !isOpen(map[value.nextCell])) return false;
  const to = pointAt(value.nextCell);
  return bounded(value.x, Math.min(from.x, to.x), Math.max(from.x, to.x))
    && bounded(value.z, Math.min(from.z, to.z), Math.max(from.z, to.z));
}

export function isCheckpoint(value: unknown): value is Checkpoint {
  if (!dictionary(value) || !integer(value.seed, 0, 0xffffffff) || !integer(value.wave, 0, maxCount - 1)
    || !bounded(value.gold, 0, maxCount) || !bounded(value.mana, 0, maxCount) || !bounded(value.coreHp, 1, RULES.coreHp)
    || !integer(value.nextUnitId, 1, maxCount) || !bounded(value.remainingYield, 0, RULES.preparationYieldSeconds)
    || !isCell(value.guard) || !isStatistics(value.stats) || !dictionary(value.spells)
    || !bounded(value.spells.burst, 0, SPELLS.burst.cooldown) || !bounded(value.spells.regen, 0, SPELLS.regen.cooldown)) return false;
  if (!isExpedition(value) || typeof value.pendingBoon !== 'boolean' || !Array.isArray(value.boons)
    || !value.boons.every(boon => typeof boon === 'string' && isBoon(boon) && isPermanentBoon(boon))
    || new Set(value.boons).size !== value.boons.length) return false;
  if (value.mode === 'campaign' && value.wave > WAVES.length) return false;
  if (value.mode === 'endless' && value.wave < WAVES.length) return false;
  if (value.pendingBoon && (value.wave === 0 || (value.mode === 'campaign' && value.wave === WAVES.length))) return false;

  if (!Array.isArray(value.map) || value.map.length !== AREA
    || !value.map.every(kind => typeof kind === 'string' && terrain.has(kind))) return false;
  const map = value.map as Terrain[];
  if (map[CORE_CELL] !== 'core' || map[GATE_CELL] !== 'gate' || map[value.guard] !== 'floor') return false;
  const distances = distanceField(map, CORE_CELL);
  if (map.some((kind, cell) => (kind === 'core' && cell !== CORE_CELL) || (kind === 'gate' && cell !== GATE_CELL)
    || (isOpen(kind) && distances[cell] < 0))) return false;

  if (!Array.isArray(value.buildings) || !Array.isArray(value.monsters) || value.buildings.length > AREA
    || value.monsters.length > RULES.monsterLimit) return false;
  const occupied = new Set<number>();
  let slots = 0;
  for (const building of value.buildings) {
    if (!isBuilding(building) || map[building.cell] !== 'floor' || occupied.has(building.cell)) return false;
    occupied.add(building.cell);
    if (building.kind === 'altar') slots += BUILDINGS.altar.slots + (building.level - 1) * 2;
  }
  if (value.monsters.length > slots) return false;

  const units = new Set<number>();
  for (const monster of value.monsters) {
    if (!isMonster(monster, map) || monster.id >= value.nextUnitId || units.has(monster.id)) return false;
    units.add(monster.id);
  }
  return true;
}

function isSettings(value: unknown): value is Settings {
  return dictionary(value) && bounded(value.volume, 0, 1) && typeof value.muted === 'boolean' && typeof value.ambience === 'boolean'
    && (value.quality === 'low' || value.quality === 'medium' || value.quality === 'high')
    && (value.speed === 1 || value.speed === 2 || value.speed === 3);
}

function isExpedition(value: Record<string, unknown>): value is Record<string, unknown> & Pick<Result, 'difficulty' | 'mode'> {
  return typeof value.difficulty === 'string' && isDifficulty(value.difficulty) && (value.mode === 'campaign' || value.mode === 'endless');
}

function isResult(value: unknown): value is Result {
  if (!dictionary(value) || !isExpedition(value)) return false;
  const { wave, seed, score, victory } = value;
  return isStatistics(value) && integer(wave, 1, maxCount) && integer(seed, 0, 0xffffffff)
    && integer(score, 0, maxCount) && typeof victory === 'boolean'
    && (value.mode === 'campaign' ? wave <= WAVES.length && (!victory || wave === WAVES.length) : wave > WAVES.length && !victory);
}

function recordKey(result: Result) {
  return result.mode + '/' + result.difficulty;
}

function isArchive(value: unknown): value is Archive {
  return dictionary(value) && isResult(value.last) && Array.isArray(value.records)
    && value.records.length >= 1 && value.records.length <= 6 && value.records.every(isResult)
    && new Set(value.records.map(recordKey)).size === value.records.length;
}

const legacyExpedition = { difficulty: DEFAULT_DIFFICULTY, mode: 'campaign' } as const;

function migrateCheckpoint(value: unknown) {
  if (!dictionary(value) || !integer(value.wave, 0, WAVES.length - 1)) return undefined;
  return { ...value, ...legacyExpedition, boons: [], pendingBoon: false };
}

function migrateArchive(value: unknown) {
  if (!dictionary(value) || !dictionary(value.last) || !dictionary(value.best)) return undefined;
  return { last: { ...value.last, ...legacyExpedition }, records: [{ ...value.best, ...legacyExpedition }] };
}

export class Saves {
  constructor(private source: () => Pick<Storage, 'getItem' | 'setItem'> = () => localStorage) {}

  checkpoint() {
    return this.read(STORAGE_KEYS.checkpoint, isCheckpoint, migrateCheckpoint);
  }

  settings(): Settings {
    const result = this.read(STORAGE_KEYS.settings, isSettings, value => dictionary(value) ? { ...value, ambience: false } : undefined);
    return result.status === 'valid' ? result.data : { ...DEFAULT_SETTINGS };
  }

  archive() {
    const result = this.read(STORAGE_KEYS.archive, isArchive, migrateArchive);
    return result.status === 'valid' ? result.data : null;
  }

  achievements() {
    const saved = this.read(STORAGE_KEYS.achievements, (value): value is Achievement[] =>
      Array.isArray(value) && value.every(id => typeof id === 'string' && Object.hasOwn(ACHIEVEMENTS, id)));
    const unlocked = new Set<Achievement>(saved.status === 'valid' ? saved.data : []);
    const archive = this.archive();
    if (archive) {
      for (const result of [archive.last, ...archive.records]) {
        const cleared = result.victory ? result.wave : result.wave - 1;
        for (const id of achieved(result, cleared, result.difficulty)) unlocked.add(id);
      }
    }
    return unlocked;
  }

  saveCheckpoint(state: Checkpoint) {
    return this.write(STORAGE_KEYS.checkpoint, state);
  }

  saveSettings(settings: Settings) {
    return this.write(STORAGE_KEYS.settings, settings);
  }

  saveResult(last: Result) {
    const key = recordKey(last);
    const records = this.archive()?.records ?? [];
    const prior = records.find(result => recordKey(result) === key);
    const better = !prior || Number(last.victory) > Number(prior.victory)
      || (last.victory === prior.victory && (last.wave > prior.wave || (last.wave === prior.wave && last.score > prior.score)));
    return this.write(STORAGE_KEYS.archive, { last, records: better ? [...records.filter(result => recordKey(result) !== key), last] : records });
  }

  saveAchievements(unlocked: ReadonlySet<Achievement>) {
    return this.write(STORAGE_KEYS.achievements, [...new Set([...this.achievements(), ...unlocked])]);
  }

  private read<T>(key: string, validate: (data: unknown) => data is T, migrate?: (data: unknown) => unknown): Read<T> {
    let raw: string | null;
    try {
      raw = this.source().getItem(key);
    } catch {
      return { status: 'unavailable' };
    }
    if (raw === null) return { status: 'none' };
    try {
      const envelope: unknown = JSON.parse(raw);
      if (dictionary(envelope)) {
        const data = envelope.version === SAVE_VERSION ? envelope.data : envelope.version === 1 ? migrate?.(envelope.data) : undefined;
        if (validate(data)) return { status: 'valid', data };
      }
    } catch {
      return { status: 'invalid' };
    }
    return { status: 'invalid' };
  }

  private write(key: string, data: unknown) {
    try {
      this.source().setItem(key, JSON.stringify({ version: SAVE_VERSION, data }));
      return true;
    } catch {
      return false;
    }
  }
}
