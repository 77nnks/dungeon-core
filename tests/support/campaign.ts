import { RULES, WAVES } from '../../src/config';
import type { Boon, Difficulty } from '../../src/config';
import { Simulation, newCheckpoint } from '../../src/game/simulation';
import { FIRST_GOLD, cellAt } from '../../src/world/map';

export const STEP = 1 / RULES.stepsPerSecond;

export function tick(game: Simulation, seconds: number) {
  for (let i = 0; i < Math.ceil(seconds * RULES.stepsPerSecond); i += 1) game.step(STEP);
}

export function newCampaign(difficulty?: Difficulty) {
  const game = new Simulation(newCheckpoint(817, difficulty));
  game.useTool('mine', FIRST_GOLD);
  game.useTool('altar', cellAt(10, 13));
  game.useTool('turret', cellAt(12, 11));
  game.useTool('well', cellAt(14, 13));
  game.useTool('vault', cellAt(15, 13));
  return game;
}

export function prepareCampaignWave(game: Simulation) {
  const artillery = [[12, 10], [12, 12], [11, 11], [13, 11], [11, 12], [13, 12], [14, 12], [10, 11]];
  const preference: Boon[] = ['forge', 'pack', 'current', 'ritual', 'gold', 'bulwark'];
  const offer = game.boonChoices;
  if (offer.length) game.chooseBoon(preference.find(boon => offer.includes(boon)) ?? offer[0]);
  tick(game, 32);
  if (game.state.wave > 0) game.useTool('vault', cellAt(15, 14));
  if (game.state.wave > 2) game.useTool('altar', cellAt(10, 14));
  if (game.state.wave > 4) game.useTool('altar', cellAt(10, 15));
  for (const [x, z] of artillery) game.useTool('turret', cellAt(x, z));
  for (const [x, z] of [[3, 5], [7, 6], [8, 9], [10, 10]]) game.useTool('flame', cellAt(x, z));
  for (const [x, z] of artillery) game.upgrade(cellAt(x, z));
  for (const ally of ['golem', 'imp', 'skeleton', 'goblin'] as const) game.summon(ally);
}

export function defendCampaignWave(game: Simulation) {
  const target = game.enemies.find(enemy => enemy.kind === 'hero') ?? game.enemies.at(0);
  if (target) game.useTool('burst', cellAt(Math.round(target.x), Math.round(target.z)));
  const wounded = game.state.monsters.find(unit => unit.hp < unit.maxHp / 2);
  if (wounded) game.useTool('regen', cellAt(Math.round(wounded.x), Math.round(wounded.z)));
  if (game.state.monsters.length < 4) game.summon('golem');
}

export function finalCheckpoint(difficulty?: Difficulty) {
  const game = newCampaign(difficulty);
  for (let wave = 0; wave < WAVES.length - 1; wave += 1) {
    prepareCampaignWave(game);
    if (!game.startWave().ok) throw new Error('Campaign setup could not start its wave');
    for (let i = 0; i < RULES.stepsPerSecond * 160 && game.phase === 'defense'; i += 1) {
      game.step(STEP);
      if (i % RULES.stepsPerSecond === 0 && game.phase === 'defense') defendCampaignWave(game);
    }
    if (game.phase !== 'preparation') throw new Error('Campaign setup could not clear its wave');
    game.takeEvents();
  }
  prepareCampaignWave(game);
  return game.state;
}
