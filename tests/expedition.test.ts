import { describe, expect, it } from 'vitest';
import { BOONS, BUILDINGS, DIFFICULTIES, ENEMIES, MONSTERS, RULES, SPELLS, WAVES, buildingLevelFactor } from '../src/config';
import type { Difficulty } from '../src/config';
import { achieved, boonOffer, waveFor } from '../src/game/expedition';
import { Simulation, newCheckpoint, outcomeScore } from '../src/game/simulation';
import { SAVE_VERSION, STORAGE_KEYS, Saves, isCheckpoint } from '../src/game/storage';
import type { Result } from '../src/game/storage';
import { CORE_CELL, FIRST_GOLD, GATE_CELL, NEIGHBORS, cellAt } from '../src/world/map';
import { STEP, defendCampaignWave, finalCheckpoint, newCampaign, prepareCampaignWave, tick } from './support/campaign';

function fight(game: Simulation) {
  expect(game.startWave()).toEqual({ ok: true });
  for (let i = 0; i < RULES.stepsPerSecond * 170 && game.phase === 'defense'; i += 1) {
    game.step(STEP);
    if (i % RULES.stepsPerSecond === 0 && game.phase === 'defense') defendCampaignWave(game);
  }
  expect(game.phase).not.toBe('defense');
}

function memoryStore() {
  const data = new Map<string, string>();
  const saves = new Saves(() => ({ getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) }));
  return { data, saves };
}

describe('difficulty and the wave route', () => {
  it.each(['story', 'normal', 'hard'] satisfies Difficulty[])('applies the %s opening and invader stats', difficulty => {
    const game = new Simulation(newCheckpoint(53, difficulty));
    const profile = DIFFICULTIES[difficulty];
    expect(game.state.gold).toBe(profile.gold);
    expect(game.state.mana).toBe(profile.mana);
    game.startWave();
    tick(game, 0.6);
    expect(game.enemies[0]).toMatchObject({
      hp: Math.round(ENEMIES.warrior.hp * profile.health),
      damage: Math.round(ENEMIES.warrior.damage * profile.attack),
    });
    expect(outcomeScore(game.state)).toBe(Math.round((1000 + RULES.coreHp * 2) * profile.score));
  });

  it('shares a cached adjacent path and updates it when a new tile opens', () => {
    const game = new Simulation(newCheckpoint(817));
    const original = game.route;
    expect(game.route).toBe(original);
    expect(original[0]).toBe(GATE_CELL);
    expect(original.at(-1)).toBe(CORE_CELL);
    const shortcut = cellAt(4, 5);
    expect(original).not.toContain(shortcut);
    expect(game.useTool('mine', shortcut).ok).toBe(true);
    expect(game.route).toContain(shortcut);
    expect(game.route).toHaveLength(original.length);
    expect(game.route.every((cell, index) => index === 0 || NEIGHBORS[game.route[index - 1]].includes(cell))).toBe(true);
  });

  it('can defeat the hero on the highest difficulty with a prepared defense', () => {
    const game = new Simulation(finalCheckpoint('hard'));
    fight(game);
    expect(game.phase).toBe('victory');
    expect(achieved(game.state.stats, game.clearedWaves, 'hard')).toContain('hard');
  });
});

describe('between-wave choices and the deeper expedition', () => {
  it('keeps exactly three choices across a pending checkpoint and only accepts one', () => {
    const { data, saves } = memoryStore();
    const game = newCampaign();
    prepareCampaignWave(game);
    fight(game);
    const choices = game.boonChoices;
    expect(choices).toHaveLength(3);
    expect(new Set(choices).size).toBe(3);
    expect(game.startWave().ok).toBe(false);
    expect(game.chooseBoon((Object.keys(BOONS) as (keyof typeof BOONS)[]).find(id => !choices.includes(id))!).ok).toBe(false);
    saves.saveCheckpoint(game.state);
    const saved = saves.checkpoint();
    if (saved.status !== 'valid') throw new Error('Pending checkpoint missing');
    const resumed = new Simulation(saved.data);
    expect(resumed.boonChoices).toEqual(choices);
    const selected = choices[0];
    expect(resumed.chooseBoon(selected).ok).toBe(true);
    const after = structuredClone(resumed.state);
    expect(resumed.chooseBoon(selected).ok).toBe(false);
    expect(resumed.state).toEqual(after);
    saves.saveCheckpoint(after);
    expect(JSON.parse(data.get(STORAGE_KEYS.checkpoint)!)).toMatchObject({ version: SAVE_VERSION, data: { pendingBoon: false } });
    expect(resumed.startWave().ok).toBe(true);
  });

  it('skips acquired permanent effects and keeps fresh offers in deep waves', () => {
    const all = ['forge', 'pack', 'current', 'ritual', 'vein', 'bulwark'] as const;
    expect(boonOffer(817, 30, all).sort()).toEqual(['gold', 'mana', 'renewal']);
    expect(boonOffer(817, 2, ['forge'])).not.toContain('forge');
    expect(boonOffer(817, 2, [])).toEqual(boonOffer(817, 2, []));
    expect(boonOffer(817, 2, []).some(id => BOONS[id].permanent)).toBe(true);
  });

  it('uses the permanent effects for production, excavation, attacks, spells, and protection', () => {
    const game = new Simulation(newCheckpoint(41));
    game.state.boons = ['forge', 'pack', 'current', 'ritual', 'vein', 'bulwark'];
    game.state.gold = 650;
    const gun = cellAt(11, 12);
    game.useTool('turret', gun);
    game.useTool('vault', cellAt(13, 13));
    game.useTool('altar', cellAt(15, 15));
    game.summon('skeleton');
    expect(game.buildingDamage(game.buildingAt(gun)!)).toBe(Math.round(BUILDINGS.turret.damage * BOONS.forge.multiplier));
    expect(game.income.gold).toBeCloseTo(BUILDINGS.vault.yieldRate * BOONS.current.multiplier);
    expect(game.income.mana).toBeCloseTo(RULES.manaPerSecond * BOONS.current.multiplier);
    expect(game.monsterDamage(game.state.monsters[0])).toBe(Math.round(MONSTERS.skeleton.damage * BOONS.pack.multiplier));
    expect(game.spellCost('burst')).toBe(Math.round(SPELLS.burst.cost * BOONS.ritual.multiplier));
    expect(game.spellCooldown('burst')).toBeCloseTo(SPELLS.burst.cooldown * BOONS.ritual.multiplier);
    const gold = game.state.gold;
    game.useTool('mine', FIRST_GOLD);
    expect(game.state.gold - gold).toBe(Math.round(RULES.goldVein * BOONS.vein.multiplier));

    const defended = new Simulation(newCheckpoint(41));
    defended.state.boons.push('bulwark');
    defended.startWave();
    for (let i = 0; i < 50 * RULES.stepsPerSecond && defended.state.coreHp === RULES.coreHp; i += 1) defended.step(STEP);
    expect(RULES.coreHp - defended.state.coreHp).toBe(Math.round(ENEMIES.warrior.damage * BOONS.bulwark.multiplier));
  });

  it('restores victory, keeps the same dungeon, and can clear deep waves including a second hero', () => {
    const { saves } = memoryStore();
    const campaign = new Simulation(finalCheckpoint());
    fight(campaign);
    expect(campaign.phase).toBe('victory');
    saves.saveCheckpoint(campaign.state);
    const saved = saves.checkpoint();
    if (saved.status !== 'valid') throw new Error('Victory checkpoint missing');
    const game = new Simulation(saved.data);
    const before = structuredClone(game.state.map);
    expect(game.phase).toBe('victory');
    expect(game.enterEndless().ok).toBe(true);
    expect(game.waveNumber).toBe(11);
    expect(game.state.map).toEqual(before);
    expect(game.state.pendingBoon).toBe(true);
    expect(game.enterEndless().ok).toBe(false);
    game.useTool('training', cellAt(13, 13));
    game.useTool('infirmary', cellAt(11, 13));
    for (let wave = 11; wave <= 15; wave += 1) {
      expect(game.waveNumber).toBe(wave);
      prepareCampaignWave(game);
      fight(game);
      expect(game.phase).toBe('preparation');
    }
    expect(game.clearedWaves).toBe(15);
    expect(achieved(game.state.stats, game.clearedWaves, 'normal')).toContain('abyss');
    expect(isCheckpoint(game.state)).toBe(true);
    expect(waveFor(817, 45)).toEqual(waveFor(817, 45));
    expect(waveFor(817, 45).roster.at(-1)).toBe('hero');
    expect(waveFor(817, 46).roster).toHaveLength(20);
  });
});

describe('tactical support and saved records', () => {
  it('applies only the strongest reachable training room and heals one wounded ally per pulse', () => {
    const game = new Simulation(newCheckpoint(8));
    game.state.gold = 800;
    const altar = cellAt(10, 13);
    const training = cellAt(11, 13);
    const recovery = cellAt(11, 14);
    game.useTool('guard', altar);
    game.useTool('altar', altar);
    game.useTool('training', training);
    game.useTool('training', cellAt(10, 14));
    game.upgrade(training);
    game.useTool('infirmary', recovery);
    game.summon('skeleton');
    game.summon('goblin');
    const [skeleton, goblin] = game.state.monsters;
    expect(game.monsterDamage(skeleton)).toBe(Math.round(MONSTERS.skeleton.damage * (1 + BUILDINGS.training.bonus * buildingLevelFactor(2))));
    skeleton.hp -= 35;
    goblin.hp -= 38;
    tick(game, 0.08);
    expect(goblin.hp).toBe(goblin.maxHp - 38 + BUILDINGS.infirmary.heal);
    expect(skeleton.hp).toBe(skeleton.maxHp - 35);
    expect(game.state.coreHp).toBe(RULES.coreHp);
    tick(game, BUILDINGS.infirmary.interval + 0.1);
    expect(skeleton.hp).toBe(skeleton.maxHp - 35 + BUILDINGS.infirmary.heal);
  });

  it('lets a slime support the defense by slowing its target', () => {
    const game = new Simulation(newCheckpoint(9));
    const nearGate = cellAt(3, 1);
    game.useTool('altar', nearGate);
    game.useTool('guard', nearGate);
    game.summon('slime');
    game.startWave();
    tick(game, 0.85);
    const [enemy] = game.enemies;
    expect(enemy.hp).toBe(ENEMIES.warrior.hp - MONSTERS.slime.damage);
    expect(enemy.slow).toBeGreaterThan(0);
    const startingZ = enemy.z;
    game.state.monsters.length = 0;
    game.step(STEP);
    expect(enemy.z - startingZ).toBeCloseTo(ENEMIES.warrior.speed * MONSTERS.slime.speedFactor * STEP);
  });

  it('migrates a v1 dungeon, settings and history and keeps scores separate', () => {
    const { data, saves } = memoryStore();
    const original = newCampaign();
    original.summon('skeleton');
    tick(original, 0.37);
    const legacy: Record<string, unknown> = { ...original.state, wave: 4 };
    for (const key of ['difficulty', 'mode', 'boons', 'pendingBoon']) delete legacy[key];
    const oldResult = { wave: 10, victory: true, seed: 817, score: 13700, defeated: 86, mined: 22, built: 15, elapsed: 850 };
    data.set(STORAGE_KEYS.checkpoint, JSON.stringify({ version: 1, data: legacy }));
    data.set(STORAGE_KEYS.settings, JSON.stringify({ version: 1, data: { volume: 0.37, quality: 'low', speed: 2, muted: true } }));
    data.set(STORAGE_KEYS.archive, JSON.stringify({ version: 1, data: { last: oldResult, best: oldResult } }));
    expect(saves.checkpoint()).toEqual({ status: 'valid', data: { ...original.state, wave: 4 } });
    expect(saves.settings()).toMatchObject({ volume: 0.37, quality: 'low', muted: true, ambience: false });
    expect(saves.archive()?.records).toEqual([{ ...oldResult, mode: 'campaign', difficulty: 'normal' }]);
    expect(saves.achievements()).toEqual(new Set(['first', 'mining', 'building', 'army', 'hero']));
    const harder: Result = { ...oldResult, mode: 'campaign', difficulty: 'hard', score: 16000 };
    const deepest: Result = { ...oldResult, wave: 16, victory: false, mode: 'endless', difficulty: 'hard', score: 19500 };
    expect(saves.saveResult(harder)).toBe(true);
    expect(saves.saveResult(deepest)).toBe(true);
    expect(saves.saveResult({ ...deepest, wave: 13, score: 22000 })).toBe(true);
    expect(saves.archive()?.records).toEqual(expect.arrayContaining([harder, deepest, { ...oldResult, mode: 'campaign', difficulty: 'normal' }]));
    expect(saves.achievements().has('abyss')).toBe(true);
    expect(saves.achievements().has('hard')).toBe(true);
  });

  it('rejects impossible campaign phases and duplicate or transient marks in storage', () => {
    const base = newCheckpoint(817);
    const finalWave = WAVES.length;
    expect(isCheckpoint({ ...base, wave: finalWave })).toBe(true);
    expect(isCheckpoint({ ...base, wave: finalWave, pendingBoon: true })).toBe(false);
    expect(isCheckpoint({ ...base, wave: finalWave + 1 })).toBe(false);
    expect(isCheckpoint({ ...base, mode: 'endless', wave: finalWave })).toBe(true);
    expect(isCheckpoint({ ...base, mode: 'endless', wave: finalWave - 1 })).toBe(false);
    expect(isCheckpoint({ ...base, wave: 2, boons: ['pack', 'pack'] })).toBe(false);
    expect(isCheckpoint({ ...base, wave: 2, boons: ['gold'] })).toBe(false);
  });
});
