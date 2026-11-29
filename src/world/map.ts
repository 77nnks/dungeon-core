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

  function carve(x1: number, z1: number, x2: number, z2: number) {
    for (let z = z1; z <= z2; z += 1) {
      for (let x = x1; x <= x2; x += 1) map[cellAt(x, z)] = 'floor';
    }
  }

  carve(3, 0, 3, 6);
  carve(2, 1, 4, 2);
  carve(3, 6, 8, 6);
  carve(8, 6, 8, 10);
  carve(8, 10, 12, 10);
  carve(12, 10, 12, 13);
  carve(10, 11, 14, 16);
  carve(9, 12, 15, 15);
  carve(11, 17, 13, 17);
  carve(5, 5, 6, 6);
  carve(7, 8, 8, 9);

  map[CORE_CELL] = 'core';
  map[GATE_CELL] = 'gate';
  map[FIRST_GOLD] = 'gold';
  map[cellAt(10, 17)] = 'mana';
  map[cellAt(2, 3)] = 'gold';
  map[cellAt(10, 9)] = 'mana';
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
