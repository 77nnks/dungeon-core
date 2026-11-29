import { describe, expect, it } from 'vitest';
import { Simulation, newCheckpoint } from '../src/game/simulation';
import { CORE_CELL, FIRST_GOLD, GATE_CELL, NEIGHBORS, distanceField, generateMap, isOpen } from '../src/world/map';
import type { Terrain } from '../src/world/map';
import { STEP, tick } from './support/campaign';

const seeds = [...Array.from({ length: 512 }, (_, seed) => seed), 706, 817, 0x80000000, 0xffffffff];

function routeAfterOpening(map: readonly Terrain[], ...walls: number[]) {
  const opened = [...map];
  for (const cell of walls) opened[cell] = 'floor';
  return distanceField(opened, CORE_CELL)[GATE_CELL];
}

describe('seeded passages', () => {
  it('repeats terrain for the same seed, varies the passages and connects every starting floor', () => {
    const routes = new Set<string>();
    const lengths = new Set<number>();
    for (const seed of seeds) {
      const game = new Simulation(newCheckpoint(seed));
      const { map, guard } = game.state;
      const field = distanceField(map, CORE_CELL);
      expect(map, 'seed ' + seed).toEqual(generateMap(seed));
      expect(map[GATE_CELL]).toBe('gate');
      expect(map[CORE_CELL]).toBe('core');
      expect(map[FIRST_GOLD]).toBe('gold');
      expect(game.isExposed(FIRST_GOLD)).toBe(true);
      expect(field[GATE_CELL]).toBeGreaterThan(22);
      expect(map.every((tile, cell) => !isOpen(tile) || field[cell] >= 0)).toBe(true);
      expect(game.route).toHaveLength(field[GATE_CELL] + 1);
      expect(game.route[0]).toBe(GATE_CELL);
      expect(game.route.at(-1)).toBe(CORE_CELL);
      expect(game.route.at(-3)).toBe(guard);
      expect(map[guard]).toBe('floor');
      routes.add(game.route.join(','));
      lengths.add(field[GATE_CELL]);
    }
    expect(routes.size).toBeGreaterThan(30);
    expect(lengths.size).toBeGreaterThan(5);
  });

  it('offers two independent one-wall shortcuts at the start of each sampled seed', () => {
    for (const seed of seeds) {
      const game = new Simulation(newCheckpoint(seed));
      const original = game.route.length - 1;
      const candidates = game.miningShortcuts.map(cell => {
        expect(game.checkTool('mine', cell).ok).toBe(true);
        const length = routeAfterOpening(game.state.map, cell);
        expect(game.miningRouteGain(cell)).toBe(original - length);
        expect(length).toBeLessThan(original);
        return { cell, length };
      });
      const independent = candidates.some((first, index) => candidates.slice(index + 1).some(second =>
        routeAfterOpening(game.state.map, first.cell, second.cell) < Math.min(first.length, second.length)));
      expect(independent, 'seed ' + seed).toBe(true);
    }
  });

  it('updates cached routes and shortcut previews after each excavation', () => {
    const game = new Simulation(newCheckpoint(817));
    const startingRoute = game.route;
    const startingShortcuts = game.miningShortcuts;
    expect(game.route).toBe(startingRoute);
    expect(game.miningShortcuts).toBe(startingShortcuts);
    expect(game.miningRouteGain(GATE_CELL)).toBe(0);
    expect(game.miningRouteGain(-1)).toBe(0);
    for (let cut = 0; cut < 2; cut += 1) {
      const before = game.route;
      const shortcut = game.miningShortcuts[0];
      const gain = game.miningRouteGain(shortcut);
      expect(gain).toBeGreaterThan(0);
      expect(game.useTool('mine', shortcut).ok).toBe(true);
      expect(game.route).toHaveLength(before.length - gain);
      expect(game.route).toContain(shortcut);
      expect(game.miningShortcuts).not.toContain(shortcut);
      expect(game.route.every((cell, index) => index === 0 || NEIGHBORS[game.route[index - 1]].includes(cell))).toBe(true);
    }
  });

  it('lets invaders use a newly opened shortcut during a wave', () => {
    const game = new Simulation(newCheckpoint(817));
    const shortcut = game.miningShortcuts.at(-1)!;
    expect(game.startWave().ok).toBe(true);
    tick(game, 0.6);
    const [firstEnemy] = game.enemies;
    expect(firstEnemy).toBeDefined();
    expect(game.useTool('mine', shortcut).ok).toBe(true);
    expect(game.route).toContain(shortcut);
    for (let i = 0; i < 40 / STEP && firstEnemy.cell !== shortcut; i += 1) {
      game.step(STEP);
    }
    expect(firstEnemy.cell).toBe(shortcut);
  });
});
