import { describe, expect, it } from 'vitest';
import { BUILDINGS, MONSTERS, RULES, SPELLS, WAVES, buildingUpgradeCost } from '../src/config';
import { FixedClock } from '../src/game/clock';
import { Simulation, newCheckpoint, outcomeScore, unitCell } from '../src/game/simulation';
import { Saves, STORAGE_KEYS, isCheckpoint } from '../src/game/storage';
import { CORE_CELL, FIRST_GOLD, GATE_CELL, cellAt, distanceField, generateMap, isOpen, pointAt, visibleThrough } from '../src/world/map';
import { STEP, tick, defendCampaignWave, newCampaign, prepareCampaignWave } from './support/campaign';

function advanceWave(sim: Simulation, intervene?: (sim: Simulation) => void) {
  expect(sim.startWave().ok).toBe(true);
  for (let i = 0; i < 160 * RULES.stepsPerSecond && sim.phase === 'defense'; i += 1) {
    sim.step(STEP);
    if (i % RULES.stepsPerSecond === 0 && sim.phase === 'defense') intervene?.(sim);
  }
  expect(sim.phase).not.toBe('defense');
}

describe('terrain and construction', () => {
  it('reproduces a seed and connects every open cell to the core', () => {
    const map = generateMap(190);
    expect(map).toEqual(generateMap(190));
    expect(map).not.toEqual(generateMap(191));
    const field = distanceField(map, CORE_CELL);
    expect(field[GATE_CELL]).toBe(22);
    expect(map.every((kind, index) => !isOpen(kind) || field[index] >= 0)).toBe(true);
  });

  it('blocks ranged line of sight around rock corners', () => {
    const map = generateMap(10);
    expect(visibleThrough(map, pointAt(cellAt(8, 6)), pointAt(cellAt(8, 10)))).toBe(true);
    expect(visibleThrough(map, pointAt(cellAt(8, 8)), pointAt(cellAt(11, 10)))).toBe(false);
    expect(visibleThrough(map, { x: 7.5, z: 9 }, { x: 8, z: 9 })).toBe(true);
  });

  it('mines contiguous ore once and rejects remote excavation', () => {
    const sim = new Simulation(newCheckpoint(20));
    expect(sim.useTool('mine', cellAt(23, 23)).ok).toBe(false);
    expect(sim.useTool('mine', FIRST_GOLD).ok).toBe(true);
    expect(sim.state.gold).toBe(RULES.startingGold + RULES.goldVein);
    expect(sim.state.map[FIRST_GOLD]).toBe('floor');
    expect(sim.useTool('mine', FIRST_GOLD).ok).toBe(false);
    expect(sim.state.stats.mined).toBe(1);
  });

  it('keeps the path open even if every path tile is built over', () => {
    const sim = new Simulation(newCheckpoint(10));
    const before = distanceField(sim.state.map, CORE_CELL)[GATE_CELL];
    sim.state.gold = 20000;
    for (let i = 0; i < sim.state.map.length; i += 1) {
      if (sim.state.map[i] === 'floor') expect(sim.useTool('spike', i).ok).toBe(true);
    }
    expect(sim.useTool('spike', GATE_CELL).ok).toBe(false);
    expect(sim.useTool('spike', CORE_CELL).ok).toBe(false);
    expect(distanceField(sim.state.map, CORE_CELL)[GATE_CELL]).toBe(before);
  });

  it('rejects stacking and insufficient funds and charges for upgrades', () => {
    const sim = new Simulation(newCheckpoint(1));
    const cell = cellAt(12, 11);
    expect(sim.useTool('turret', cell).ok).toBe(true);
    expect(sim.useTool('spike', cell).ok).toBe(false);
    expect(sim.state.gold).toBe(RULES.startingGold - BUILDINGS.turret.cost);
    expect(sim.upgrade(cell).ok).toBe(true);
    expect(sim.buildingAt(cell)?.level).toBe(2);
    const remaining = RULES.startingGold - BUILDINGS.turret.cost - buildingUpgradeCost('turret', 1);
    expect(sim.state.gold).toBe(remaining);
    expect(sim.useTool('turret', cellAt(12, 12))).toMatchObject({ ok: false, message: expect.stringContaining('不足') });
    expect(sim.state.gold).toBe(remaining);
  });

  it('starts and stops passive preparation income after its reserve is used', () => {
    const sim = new Simulation(newCheckpoint(1));
    expect(sim.useTool('vault', cellAt(11, 13)).ok).toBe(true);
    expect(sim.useTool('well', cellAt(13, 13)).ok).toBe(true);
    tick(sim, RULES.preparationYieldSeconds + 1);
    const { gold, mana, remainingYield } = sim.state;
    expect(gold).toBeCloseTo(RULES.startingGold - BUILDINGS.vault.cost - BUILDINGS.well.cost + RULES.preparationYieldSeconds * BUILDINGS.vault.yieldRate);
    expect(mana).toBeCloseTo(RULES.startingMana + RULES.preparationYieldSeconds * (RULES.manaPerSecond + BUILDINGS.well.yieldRate));
    expect(remainingYield).toBe(0);
    tick(sim, 15);
    expect(sim.state.gold).toBe(gold);
    expect(sim.state.mana).toBe(mana);
  });
});

describe('combat and campaign', () => {
  it('requires an altar and enforces roster size and mana costs', () => {
    const sim = new Simulation(newCheckpoint(7));
    expect(sim.summon('goblin').ok).toBe(false);
    sim.useTool('altar', cellAt(11, 13));
    sim.state.mana = 200;
    for (let i = 0; i < 4; i += 1) expect(sim.summon('goblin').ok).toBe(true);
    const mana = 200 - MONSTERS.goblin.cost * 4;
    expect(sim.state.mana).toBe(mana);
    expect(sim.summon('goblin').ok).toBe(false);
    expect(sim.state.mana).toBe(mana);
    sim.upgrade(cellAt(11, 13));
    expect(sim.capacity).toBe(6);
  });

  it('spends mana only on a valid spell, honors cooldowns and heals', () => {
    const sim = new Simulation(newCheckpoint(7));
    sim.useTool('altar', cellAt(10, 13));
    sim.summon('skeleton');
    const [monster] = sim.state.monsters;
    monster.hp -= 65;
    const mana = sim.state.mana;
    expect(sim.useTool('burst', monster.cell).ok).toBe(false);
    expect(sim.state.mana).toBe(mana);
    expect(sim.useTool('regen', monster.cell).ok).toBe(true);
    expect(monster.hp).toBe(monster.maxHp);
    expect(sim.state.mana).toBe(mana - SPELLS.regen.cost);
    expect(sim.useTool('regen', monster.cell).ok).toBe(false);
    tick(sim, SPELLS.regen.cooldown + 1);
    expect(sim.state.spells.regen).toBe(0);
  });

  it('loses when the first wave reaches a completely undefended core', () => {
    const sim = new Simulation(newCheckpoint(12));
    advanceWave(sim);
    expect(sim.phase).toBe('defeat');
    expect(sim.state.coreHp).toBe(0);
    expect(sim.takeEvents()).toContainEqual({ type: 'result', victory: false });
    expect(sim.startWave().ok).toBe(false);
  });

  it('routes an entire late-game squad at once without crossing rock tiles', () => {
    const sim = new Simulation(newCheckpoint(91));
    sim.state.wave = 7;
    sim.startWave();
    tick(sim, 19);
    expect(sim.enemies).toHaveLength(WAVES[7].roster.length);
    expect(sim.enemies.every(enemy => isOpen(sim.state.map[unitCell(enemy)]))).toBe(true);
    expect(sim.phase).toBe('defense');
  });

  it('clears all ten waves with a mixed defense, including the final hero', () => {
    const sim = newCampaign();
    let largestWave = 0;

    for (const wave of WAVES) {
      prepareCampaignWave(sim);
      advanceWave(sim, battle => {
        largestWave = Math.max(largestWave, battle.enemyCount);
        defendCampaignWave(battle);
      });
      expect(sim.phase).not.toBe('defeat');
      expect(sim.takeEvents().find(event => event.type === 'wave-clear')).toMatchObject({ gold: wave.gold, mana: wave.mana });
    }
    expect(sim.phase).toBe('victory');
    expect(largestWave).toBeGreaterThan(10);
    expect(sim.state.stats.defeated).toBe(WAVES.reduce((count, wave) => count + wave.roster.length, 0));
    expect(outcomeScore(sim.state)).toBeGreaterThan(12000);
  });
});

describe('checkpoints and fixed time', () => {
  it('round-trips a prepared dungeon with moving monsters and settings', () => {
    const data = new Map<string, string>();
    const saves = new Saves(() => ({ getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) }));
    const sim = new Simulation(newCheckpoint(5876));
    sim.useTool('mine', FIRST_GOLD);
    sim.useTool('altar', FIRST_GOLD);
    sim.summon('goblin');
    tick(sim, 0.5);
    expect(saves.saveCheckpoint(sim.state)).toBe(true);
    expect(saves.checkpoint()).toEqual({ status: 'valid', data: sim.state });
    expect(saves.saveSettings({ volume: 0.2, muted: true, ambience: false, quality: 'low', speed: 2 })).toBe(true);
    expect(saves.settings()).toEqual({ volume: 0.2, muted: true, ambience: false, quality: 'low', speed: 2 });
  });

  it('handles disabled storage, broken JSON, incompatible versions and illegal board shapes', () => {
    const bad = new Saves(() => { throw new Error('Storage disabled'); });
    expect(bad.checkpoint().status).toBe('unavailable');
    expect(bad.saveCheckpoint(newCheckpoint(1))).toBe(false);
    let raw = '{corrupt';
    const saves = new Saves(() => ({ getItem: key => key === STORAGE_KEYS.checkpoint ? raw : null, setItem: () => {} }));
    expect(saves.checkpoint().status).toBe('invalid');
    raw = JSON.stringify({ version: 999, data: newCheckpoint(4) });
    expect(saves.checkpoint().status).toBe('invalid');
    const broken = newCheckpoint(42);
    broken.map[cellAt(3, 4)] = 'rock';
    expect(isCheckpoint(broken)).toBe(false);
    expect(isCheckpoint({ ...newCheckpoint(4), gold: -10 })).toBe(false);
  });

  it('uses bounded fixed steps and drops paused or hidden time', () => {
    const fixed = new FixedClock();
    const calls: number[] = [];
    fixed.advance(10, 1, true, dt => calls.push(dt));
    expect(calls).toEqual([]);
    fixed.advance(20, 2, false, dt => calls.push(dt));
    expect(calls).toEqual(Array(5).fill(1 / RULES.stepsPerSecond));
  });
});
