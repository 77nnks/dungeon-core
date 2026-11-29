import { BUILDINGS, MONSTERS, RULES, SPELLS, WAVES } from '../config';
import type { BuildingKind, MonsterKind } from '../config';
import { AREA, CORE_CELL, GATE_CELL, NEIGHBORS, distanceField, isCell, isOpen, pointAt } from '../world/map';
import type { Terrain } from '../world/map';
import type { Building, Checkpoint, Monster, Statistics } from './simulation';

export type Quality = 'low' | 'medium' | 'high';
export type Speed = 1 | 2 | 3;
export interface Settings { volume: number; muted: boolean; quality: Quality; speed: Speed }
export interface Result extends Statistics { victory: boolean; wave: number; seed: number; score: number }
interface Archive { last: Result; best: Result }
type Read<T> = { status: 'valid'; data: T } | { status: 'none' | 'invalid' | 'unavailable' };

export const DEFAULT_SETTINGS: Settings = { volume: 0.62, muted: false, quality: 'high', speed: 1 };
export const STORAGE_KEYS = {
  checkpoint: 'dungeon-core:checkpoint', settings: 'dungeon-core:settings', archive: 'dungeon-core:archive',
} as const;
const SCHEMA = 1;
const terrain = new Set(['rock', 'gold', 'mana', 'floor', 'core', 'gate']);
const dictionary = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const bounded = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const integer = (value: unknown, min: number, max: number): value is number =>
  bounded(value, min, max) && Number.isInteger(value);

function isStatistics(value: unknown): value is Statistics {
  return dictionary(value) && integer(value.defeated, 0, 10000) && integer(value.mined, 0, AREA)
    && integer(value.built, 0, AREA) && bounded(value.elapsed, 0, Number.MAX_SAFE_INTEGER);
}

function isBuilding(value: unknown): value is Building {
  return dictionary(value) && isCell(value.cell) && typeof value.kind === 'string' && Object.hasOwn(BUILDINGS, value.kind)
    && integer(value.level, 1, RULES.maxBuildingLevel) && bounded(value.cooldown, 0, 120);
}

function isMonster(value: unknown, map: readonly Terrain[]): value is Monster {
  if (!dictionary(value) || value.team !== 'monster' || typeof value.kind !== 'string' || !Object.hasOwn(MONSTERS, value.kind)
    || !integer(value.id, 1, 1000000) || !isCell(value.cell) || !isOpen(map[value.cell])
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
  if (!dictionary(value) || !integer(value.seed, 0, 0xffffffff) || !integer(value.wave, 0, WAVES.length - 1)
    || !bounded(value.gold, 0, 1e9) || !bounded(value.mana, 0, 1e9) || !bounded(value.coreHp, 1, RULES.coreHp)
    || !integer(value.nextUnitId, 1, 1000001) || !bounded(value.remainingYield, 0, RULES.preparationYieldSeconds)
    || !isCell(value.guard) || !isStatistics(value.stats) || !dictionary(value.spells)
    || !bounded(value.spells.burst, 0, SPELLS.burst.cooldown) || !bounded(value.spells.regen, 0, SPELLS.regen.cooldown)) return false;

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
  return dictionary(value) && bounded(value.volume, 0, 1) && typeof value.muted === 'boolean'
    && (value.quality === 'low' || value.quality === 'medium' || value.quality === 'high')
    && (value.speed === 1 || value.speed === 2 || value.speed === 3);
}

function isResult(value: unknown): value is Result {
  if (!dictionary(value)) return false;
  const { wave, seed, score, victory } = value;
  return isStatistics(value) && integer(wave, 1, WAVES.length) && integer(seed, 0, 0xffffffff)
    && integer(score, 0, 1e9) && typeof victory === 'boolean';
}

export class Saves {
  constructor(private source: () => Pick<Storage, 'getItem' | 'setItem'> = () => localStorage) {}

  checkpoint() {
    return this.read(STORAGE_KEYS.checkpoint, isCheckpoint);
  }

  settings(): Settings {
    const result = this.read(STORAGE_KEYS.settings, isSettings);
    return result.status === 'valid' ? result.data : { ...DEFAULT_SETTINGS };
  }

  archive() {
    const result = this.read(STORAGE_KEYS.archive, (value): value is Archive =>
      dictionary(value) && isResult(value.last) && isResult(value.best));
    return result.status === 'valid' ? result.data : null;
  }

  saveCheckpoint(state: Checkpoint) {
    return this.write(STORAGE_KEYS.checkpoint, state);
  }

  saveSettings(settings: Settings) {
    return this.write(STORAGE_KEYS.settings, settings);
  }

  saveResult(last: Result) {
    const prior = this.archive()?.best;
    const best = !prior || Number(last.victory) > Number(prior.victory)
      || (last.victory === prior.victory && last.score > prior.score) ? last : prior;
    return this.write(STORAGE_KEYS.archive, { last, best });
  }

  private read<T>(key: string, validate: (data: unknown) => data is T): Read<T> {
    let raw: string | null;
    try {
      raw = this.source().getItem(key);
    } catch {
      return { status: 'unavailable' };
    }
    if (raw === null) return { status: 'none' };
    try {
      const envelope: unknown = JSON.parse(raw);
      if (dictionary(envelope) && envelope.version === SCHEMA && validate(envelope.data)) {
        return { status: 'valid', data: envelope.data };
      }
    } catch {
      return { status: 'invalid' };
    }
    return { status: 'invalid' };
  }

  private write(key: string, data: unknown) {
    try {
      this.source().setItem(key, JSON.stringify({ version: SCHEMA, data }));
      return true;
    } catch {
      return false;
    }
  }
}

export function isBuildingKind(value: string): value is BuildingKind {
  return Object.hasOwn(BUILDINGS, value);
}

export function isMonsterKind(value: string): value is MonsterKind {
  return Object.hasOwn(MONSTERS, value);
}
