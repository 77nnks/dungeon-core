import { RULES } from '../config';

export type Terrain = 'rock' | 'gold' | 'mana' | 'floor' | 'core' | 'gate';
export interface Point { x: number; z: number }

export const SIZE = RULES.size;
export const AREA = SIZE * SIZE;
export const cellAt = (x: number, z: number) => z * SIZE + x;
export const pointAt = (cell: number): Point => ({ x: cell % SIZE, z: Math.floor(cell / SIZE) });
export const CORE_CELL = cellAt(12, 13);
export const GATE_CELL = cellAt(3, 0);
export const FIRST_GOLD = cellAt(15, 11);
export const DEFAULT_GUARD = cellAt(12, 11);
export const CORE_POINT = pointAt(CORE_CELL);
export const GATE_POINT = pointAt(GATE_CELL);
export const isCell = (cell: unknown): cell is number =>
  typeof cell === 'number' && Number.isInteger(cell) && cell >= 0 && cell < AREA;
export const inMap = (x: number, z: number) => x >= 0 && x < SIZE && z >= 0 && z < SIZE;
export const isOpen = (terrain: Terrain) => terrain === 'floor' || terrain === 'core' || terrain === 'gate';
export const distanceSquared = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;

export const NEIGHBORS = Array.from({ length: AREA }, (_, cell) => {
  const { x, z } = pointAt(cell);
  return [[x, z - 1], [x + 1, z], [x, z + 1], [x - 1, z]]
    .filter(([nx, nz]) => inMap(nx, nz))
    .map(([nx, nz]) => cellAt(nx, nz));
});

export function seeded(seed: number) {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mix = Math.imul(state ^ (state >>> 15), 1 | state);
    mix ^= mix + Math.imul(mix ^ (mix >>> 7), 61 | mix);
    return ((mix ^ (mix >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateMap(seed: number): Terrain[] {
  const random = seeded(seed);
  const map: Terrain[] = Array.from({ length: AREA }, () => {
    const roll = random();
    return roll < 0.12 ? 'gold' : roll < 0.232 ? 'mana' : 'rock';
  });
  const layoutRandom = seeded(seed ^ 0x9e3779b9);
  const pick = <T>(options: readonly T[]): T => options[Math.floor(layoutRandom() * options.length)];

  function carve(x1: number, z1: number, x2: number, z2: number) {
    for (let z = Math.min(z1, z2); z <= Math.max(z1, z2); z += 1) {
      for (let x = Math.min(x1, x2); x <= Math.max(x1, x2); x += 1) map[cellAt(x, z)] = 'floor';
    }
  }

  // Each bend leaves a one-tile wall between its two ends. Keep the entrance
  // bend and crossing at least two rows apart so neither cut needs the other.
  const entranceTurn = pick([3, 4]);
  const entranceReturn = entranceTurn + 2;
  const entranceSide = pick([1, 5, 6]);
  const crossing = pick([8, 9]);
  const middleTurn = pick([8, 9, 10]);
  const middleReturn = middleTurn + 2;
  const south = crossing === 8 && layoutRandom() < 0.5;
  const middleSide = south ? 9 : crossing - pick([2, 3]);
  // A south-facing bend needs rock between it and the approach to the core.
  const approach = pick([10, 12, 14, 17].filter(x => x >= middleReturn + (south ? 2 : 0)));

  carve(2, 1, 4, 2);
  carve(3, 0, 3, entranceTurn);
  carve(3, entranceTurn, entranceSide, entranceTurn);
  carve(entranceSide, entranceTurn, entranceSide, entranceReturn);
  carve(entranceSide, entranceReturn, 3, entranceReturn);
  carve(3, entranceReturn, 3, crossing);
  carve(3, crossing, middleTurn, crossing);
  carve(middleTurn, crossing, middleTurn, middleSide);
  carve(middleTurn, middleSide, middleReturn, middleSide);
  carve(middleReturn, middleSide, middleReturn, crossing);
  carve(middleReturn, crossing, approach, crossing);
  if (approach === 17) {
    carve(approach, crossing, approach, 14);
    carve(approach, 14, 15, 14);
  } else {
    carve(approach, crossing, approach, 11);
  }

  carve(10, 11, 14, 16);
  carve(9, 12, 15, 15);
  carve(11, 17, 13, 17);

  // Small side chambers fit ranged defenses without opening a shortcut by default.
  for (let alcove = 0; alcove < 3; alcove += 1) {
    const candidates: number[] = [];
    for (let z = 3; z <= 10; z += 1) {
      for (let x = 1; x <= 19; x += 1) {
        const cell = cellAt(x, z);
        if (!isOpen(map[cell]) && NEIGHBORS[cell].filter(next => isOpen(map[next])).length === 1) {
          candidates.push(cell);
        }
      }
    }
    if (candidates.length) map[pick(candidates)] = 'floor';
  }

  map[CORE_CELL] = 'core';
  map[GATE_CELL] = 'gate';
  map[FIRST_GOLD] = 'gold';
  map[cellAt(10, 17)] = 'mana';
  return map;
}

export function distanceField(map: readonly Terrain[], target: number): Int16Array {
  const distances = new Int16Array(AREA).fill(-1);
  if (!isOpen(map[target])) return distances;

  const queue = new Int16Array(AREA);
  let end = 1;
  queue[0] = target;
  distances[target] = 0;
  for (let head = 0; head < end; head += 1) {
    const cell = queue[head];
    for (const next of NEIGHBORS[cell]) {
      if (distances[next] === -1 && isOpen(map[next])) {
        distances[next] = distances[cell] + 1;
        queue[end++] = next;
      }
    }
  }
  return distances;
}

export function stepToward(distances: Int16Array, cell: number) {
  return NEIGHBORS[cell].find(next => distances[next] === distances[cell] - 1);
}

export function traceRoute(distances: Int16Array, start: number) {
  const cells = [start];
  let cell = start;
  while (distances[cell] > 0) {
    const next = stepToward(distances, cell);
    if (next === undefined) break;
    cells.push(next);
    cell = next;
  }
  return cells;
}

export function visibleThrough(map: readonly Terrain[], from: Point, to: Point): boolean {
  // Step through the grid boundaries along the sight line. Corner crossings need an open side.
  let x = Math.round(from.x);
  let z = Math.round(from.z);
  const targetX = Math.round(to.x);
  const targetZ = Math.round(to.z);
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const stepX = Math.sign(dx);
  const stepZ = Math.sign(dz);
  const strideX = dx === 0 ? Infinity : 1 / Math.abs(dx);
  const strideZ = dz === 0 ? Infinity : 1 / Math.abs(dz);
  let boundaryX = dx === 0 ? Infinity : (x + stepX * 0.5 - from.x) / dx;
  let boundaryZ = dz === 0 ? Infinity : (z + stepZ * 0.5 - from.z) / dz;
  const open = (cx: number, cz: number) => inMap(cx, cz) && isOpen(map[cellAt(cx, cz)]);

  while (x !== targetX || z !== targetZ) {
    // An endpoint on a boundary can round to either side. Finish on its rounded cell.
    const nextX = x === targetX ? Infinity : boundaryX;
    const nextZ = z === targetZ ? Infinity : boundaryZ;
    if (Math.abs(nextX - nextZ) < 1e-9) {
      if (!open(x + stepX, z) && !open(x, z + stepZ)) return false;
      x += stepX;
      z += stepZ;
      boundaryX += strideX;
      boundaryZ += strideZ;
    } else if (nextX < nextZ) {
      x += stepX;
      boundaryX += strideX;
    } else {
      z += stepZ;
      boundaryZ += strideZ;
    }
    if (!open(x, z)) return false;
  }
  return true;
}
