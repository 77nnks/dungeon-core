import { BOONS, WAVES, isPermanentBoon } from '../config';
import type { Boon, Difficulty, EnemyKind, PermanentBoon, Wave } from '../config';
import { seeded } from '../world/map';
import type { Statistics } from './simulation';

const boonIds = Object.keys(BOONS) as Boon[];

export function boonOffer(seed: number, wave: number, chosen: readonly PermanentBoon[]): Boon[] {
  const random = seeded(seed ^ Math.imul(wave, 0x9e3779b9) ^ 0x4d02c7a1);
  const pool = boonIds.filter(boon => !isPermanentBoon(boon) || !chosen.includes(boon));
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const offer = pool.slice(0, 3);
  if (!offer.some(isPermanentBoon)) {
    const permanent = pool.find(isPermanentBoon);
    if (permanent) offer[2] = permanent;
  }
  return offer;
}

type Invader = EnemyKind | 'captain';
const deepFormations: { name: string; hint: string; pool: readonly Invader[] }[] = [
  { name: '深層の急襲', hint: '盗賊を減速させ、罠の射程に留めよう。', pool: ['warrior', 'rogue', 'rogue', 'archer', 'mage', 'paladin'] },
  { name: '深層の盾列', hint: '聖騎士の隊列を砲台で削り、前衛を回復しよう。', pool: ['paladin', 'paladin', 'mage', 'warrior', 'archer', 'captain'] },
  { name: '深層の魔術隊', hint: '岩陰で射線を切り、密集した場所を魔法で狙おう。', pool: ['mage', 'mage', 'rogue', 'archer', 'paladin', 'warrior'] },
];

export function waveFor(seed: number, wave: number): Wave {
  if (wave <= WAVES.length) return WAVES[Math.max(1, wave) - 1];
  const depth = wave - WAVES.length;
  const formation = deepFormations[(depth - 1) % deepFormations.length];
  const random = seeded(seed ^ Math.imul(wave, 0x6d2b79f5));
  const boss = depth % 5 === 0;
  const size = Math.min(20, 12 + Math.floor(depth / 2));
  const roster = Array.from({ length: size - Number(boss) }, () => formation.pool[Math.floor(random() * formation.pool.length)]);
  if (boss) roster.push('hero');
  return {
    name: boss ? '深層の勇者' : formation.name,
    hint: boss ? '遠征隊の最後に深層の勇者が侵入する。' : formation.hint,
    roster, interval: Math.max(0.83, 1.68 - depth * 0.046),
    gold: 145 + Math.min(depth, 75) * 14, mana: 72 + Math.min(depth, 45) * 5,
  };
}

export const ACHIEVEMENTS = {
  first: { name: '最初の防衛', description: '第1波を防衛する。', icon: 'shield' },
  mining: { name: '地層の探査者', description: '1回の遠征で18タイルを採掘する。', icon: 'mine' },
  building: { name: '地底建築家', description: '1回の遠征で施設を12基建てる。', icon: 'vault' },
  army: { name: '王国軍を迎え撃つ', description: '1回の遠征で冒険者を40体撃破する。', icon: 'swords' },
  hero: { name: '勇者を退けし者', description: '第10波の勇者を倒し、キャンペーンをクリアする。', icon: 'core' },
  hard: { name: '苛烈の心臓', description: '難易度「苛烈」でキャンペーンをクリアする。', icon: 'flame' },
  abyss: { name: '深層の番人', description: '深層防衛で第15波を突破する。', icon: 'gate' },
} as const;
export type Achievement = keyof typeof ACHIEVEMENTS;

export function achieved(stats: Statistics, cleared: number, difficulty: Difficulty): Achievement[] {
  const unlocked: Achievement[] = [];
  if (cleared >= 1) unlocked.push('first');
  if (stats.mined >= 18) unlocked.push('mining');
  if (stats.built >= 12) unlocked.push('building');
  if (stats.defeated >= 40) unlocked.push('army');
  if (cleared >= WAVES.length) unlocked.push('hero');
  if (cleared >= WAVES.length && difficulty === 'hard') unlocked.push('hard');
  if (cleared >= 15) unlocked.push('abyss');
  return unlocked;
}
