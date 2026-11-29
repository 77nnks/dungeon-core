export const RULES = {
  size: 24,
  coreHp: 460,
  startingGold: 235,
  startingMana: 106,
  manaPerSecond: 1.2,
  preparationYieldSeconds: 38,
  goldVein: 42,
  manaVein: 38,
  coreRecovery: 32,
  monsterRecovery: 0.32,
  monsterLimit: 18,
  guardRadius: 4.5,
  maxBuildingLevel: 3,
  stepsPerSecond: 24,
} as const;

export const DIFFICULTIES = {
  story: { name: '入門', description: '敵の体力と攻撃力が低く、資源を多く持って始めます。', gold: 280, mana: 128, health: 0.77, attack: 0.73, recovery: 46, score: 0.85 },
  normal: { name: '標準', description: '資源管理と防衛のバランスを楽しめる基本の難易度です。', gold: RULES.startingGold, mana: RULES.startingMana, health: 1, attack: 1, recovery: RULES.coreRecovery, score: 1 },
  hard: { name: '苛烈', description: '敵が強化され、コアの波間回復も少なくなります。', gold: 218, mana: 98, health: 1.23, attack: 1.21, recovery: 23, score: 1.25 },
} as const;
export type Difficulty = keyof typeof DIFFICULTIES;
export type ExpeditionMode = 'campaign' | 'endless';
export const DEFAULT_DIFFICULTY: Difficulty = 'normal';

export const BOONS = {
  forge: { name: '鍛冶の刻印', description: '砲台と罠のダメージが22%増える。', icon: 'turret', permanent: true, multiplier: 1.22 },
  pack: { name: '群勢の刻印', description: '魔物の攻撃力が18%増える。', icon: 'summon', permanent: true, multiplier: 1.18 },
  current: { name: '霊脈の刻印', description: '財宝庫とマナの生成量が25%増える。', icon: 'well', permanent: true, multiplier: 1.25 },
  ritual: { name: '儀式の刻印', description: '魔法の消費マナと再使用時間が20%減る。', icon: 'magic', permanent: true, multiplier: 0.8 },
  vein: { name: '地脈の刻印', description: '鉱脈から得る資源が35%増える。', icon: 'mine', permanent: true, multiplier: 1.35 },
  bulwark: { name: '岩心の刻印', description: 'コアへのダメージを20%軽減する。', icon: 'shield', permanent: true, multiplier: 0.8 },
  gold: { name: '埋蔵金', description: 'ゴールドを85獲得する。', icon: 'gold', permanent: false, amount: 85 },
  mana: { name: '精製魔石', description: 'マナを68獲得する。', icon: 'mana', permanent: false, amount: 68 },
  renewal: { name: '再生の地下水', description: 'コアを70HP回復し、マナを25獲得する。', icon: 'regen', permanent: false, amount: 70, mana: 25 },
} as const;
export type Boon = keyof typeof BOONS;
export type PermanentBoon = { [K in Boon]: typeof BOONS[K]['permanent'] extends true ? K : never }[Boon];

export const BUILDINGS = {
  vault: { name: '財宝庫', type: '施設', color: '#f5c451', cost: 62, description: 'ゴールドを継続生成する。', yieldRate: 1.4 },
  well: { name: '魔力生成室', type: '施設', color: '#b793ff', cost: 58, description: 'マナを継続生成する。', yieldRate: 1.7 },
  altar: { name: '召喚室', type: '施設', color: '#c29aff', cost: 55, description: '魔物の召喚を解放し、編成枠を4体増やす。', slots: 4 },
  spike: { name: 'スパイクトラップ', type: '罠', color: '#edbb79', cost: 36, description: '踏んだ冒険者を鉄杭で貫く。', damage: 38, interval: 2.5, reach: 0.62 },
  flame: { name: '火炎トラップ', type: '罠', color: '#ff8755', cost: 76, description: '敵が踏むと周囲を炎で焼く。', damage: 38, interval: 3, reach: 1.65 },
  turret: { name: '魔力砲台', type: '防衛施設', color: '#d0a1ff', cost: 98, description: '岩に遮られていない敵に魔力弾を放つ。', damage: 28, interval: 1.05, reach: 3.3 },
  training: { name: '訓練室', type: '補助施設', color: '#e1bd8c', cost: 80, description: '射線の通る範囲内で戦う魔物の攻撃力を上げる。複数の訓練室の効果は重ならない。', bonus: 0.2, reach: 2.25 },
  infirmary: { name: '回復室', type: '補助施設', color: '#87e0b5', cost: 72, description: '射線の通る範囲内で最も傷ついた魔物を定期的に回復する。', heal: 20, interval: 2.9, reach: 2.15 },
} as const;

export const MONSTERS = {
  goblin: { name: 'ゴブリン', hp: 72, damage: 14, interval: 0.8, speed: 2.6, reach: 0.95, cost: 25, color: '#80c08e', description: '素早い近接型' },
  slime: { name: 'スライム', hp: 96, damage: 9, interval: 1.1, speed: 1.68, reach: 1.0, cost: 31, color: '#78ddbf', description: '攻撃した敵を減速', slowFor: 2.2, speedFactor: 0.64 },
  skeleton: { name: 'スケルトン', hp: 128, damage: 22, interval: 0.96, speed: 1.93, reach: 1.04, cost: 37, color: '#ebdcb8', description: '近接戦の主力' },
  imp: { name: 'インプ', hp: 84, damage: 23, interval: 1.23, speed: 2.24, reach: 3.15, cost: 45, color: '#dd8fff', description: '遠距離魔法型' },
  golem: { name: 'ゴーレム', hp: 308, damage: 42, interval: 1.46, speed: 1.32, reach: 1.15, cost: 72, color: '#96aafd', description: '高耐久の前衛' },
} as const;

export const ENEMIES = {
  warrior: { name: '戦士', hp: 74, damage: 12, interval: 1.16, speed: 1.48, reach: 0.96, bounty: 9, color: '#e4a879' },
  rogue: { name: '盗賊', hp: 52, damage: 10, interval: 0.79, speed: 2.23, reach: 0.92, bounty: 8, color: '#e9b1a1' },
  archer: { name: '弓使い', hp: 68, damage: 13, interval: 1.38, speed: 1.48, reach: 3.15, bounty: 12, color: '#8bbfa5' },
  mage: { name: '魔法使い', hp: 84, damage: 23, interval: 1.65, speed: 1.32, reach: 3.05, bounty: 15, color: '#a4c5fe' },
  paladin: { name: '聖騎士', hp: 168, damage: 21, interval: 1.18, speed: 1.11, reach: 1.08, bounty: 19, color: '#ffdc9b' },
  hero: { name: '勇者', hp: 610, damage: 37, interval: 1.06, speed: 1.08, reach: 1.55, bounty: 68, color: '#fff1ba' },
} as const;

export type BuildingKind = keyof typeof BUILDINGS;
export type MonsterKind = keyof typeof MONSTERS;
export type EnemyKind = keyof typeof ENEMIES;
export const isBuildingKind = (value: string): value is BuildingKind => Object.hasOwn(BUILDINGS, value);
export const isMonsterKind = (value: string): value is MonsterKind => Object.hasOwn(MONSTERS, value);
export const isDifficulty = (value: string): value is Difficulty => Object.hasOwn(DIFFICULTIES, value);
export const isBoon = (value: string): value is Boon => Object.hasOwn(BOONS, value);
export const isPermanentBoon = (value: Boon): value is PermanentBoon => BOONS[value].permanent;

export const SUPPORT_BUILDINGS = ['training', 'infirmary'] as const;

export const SPELLS = {
  burst: { name: 'ダークバースト', cost: 40, cooldown: 16, reach: 2.3, amount: 96, color: '#cc8aff', description: '範囲内の冒険者に96ダメージ。' },
  regen: { name: '再生の儀式', cost: 32, cooldown: 18, reach: 2.7, amount: 100, color: '#65e2a1', description: '範囲内の魔物を100HP回復。' },
} as const;
export type SpellKind = keyof typeof SPELLS;
export type Tool = 'inspect' | 'mine' | 'guard' | BuildingKind | SpellKind;

export interface Wave {
  name: string;
  hint: string;
  roster: readonly (EnemyKind | 'captain')[];
  interval: number;
  gold: number;
  mana: number;
}

export const WAVES: readonly Wave[] = [
  { name: '最初の侵入者', hint: 'コアへ続く通路に砲台を置き、魔物を待機させよう。', roster: ['warrior', 'warrior', 'warrior'], interval: 2.6, gold: 58, mana: 36 },
  { name: '斥候の報告', hint: '襲撃が長引く前に財宝庫と魔力生成室を用意しよう。', roster: ['warrior', 'rogue', 'warrior', 'warrior', 'warrior'], interval: 2.2, gold: 68, mana: 40 },
  { name: '疾風の盗賊団', hint: '素早い盗賊は曲がり角の罠に誘い込もう。', roster: ['rogue', 'rogue', 'warrior', 'rogue', 'rogue', 'warrior', 'rogue'], interval: 1.65, gold: 78, mana: 44 },
  { name: '暗がりを射る矢', hint: '遠距離攻撃は岩盤で遮れる。角の内側で迎え撃とう。', roster: ['warrior', 'archer', 'archer', 'rogue', 'warrior', 'archer', 'mage'], interval: 1.95, gold: 88, mana: 48 },
  { name: '金剛の隊長', hint: '重装の隊長に備えて、前衛を回復できるようにしよう。', roster: ['warrior', 'archer', 'paladin', 'warrior', 'mage', 'captain', 'rogue'], interval: 2.35, gold: 110, mana: 55 },
  { name: '混成遠征軍', hint: '火炎トラップとダークバーストで集団を狙おう。', roster: ['rogue', 'warrior', 'archer', 'mage', 'paladin', 'rogue', 'rogue', 'mage', 'archer', 'warrior'], interval: 1.75, gold: 116, mana: 57 },
  { name: '白銀の盾列', hint: '高耐久の冒険者には継続火力が必要だ。砲台の増設や強化を。', roster: ['paladin', 'archer', 'paladin', 'mage', 'paladin', 'warrior', 'paladin', 'mage', 'captain'], interval: 2.1, gold: 127, mana: 62 },
  { name: '大隊の足音', hint: '短い間隔で大隊が到着する。長い通路で敵を削ろう。', roster: ['rogue', 'warrior', 'warrior', 'archer', 'rogue', 'mage', 'paladin', 'rogue', 'rogue', 'archer', 'mage', 'warrior', 'paladin', 'archer'], interval: 1.38, gold: 135, mana: 68 },
  { name: '王国の精鋭', hint: '隊長と魔法使いの組み合わせに備え、魔物の枠を使い切ろう。', roster: ['paladin', 'archer', 'mage', 'captain', 'rogue', 'archer', 'paladin', 'mage', 'paladin', 'captain', 'mage', 'rogue'], interval: 1.65, gold: 144, mana: 72 },
  { name: '勇者、地底へ', hint: '勇者が最後に現れる。前衛と砲台を重ね、魔法を温存しよう。', roster: ['archer', 'rogue', 'mage', 'paladin', 'warrior', 'archer', 'captain', 'mage', 'paladin', 'rogue', 'mage', 'hero'], interval: 1.9, gold: 200, mana: 100 },
];

export const BUILD_KEYS: readonly Tool[] = ['mine', 'vault', 'well', 'altar', 'spike', 'flame', 'turret', 'guard'];
export const buildingLevelFactor = (level: number) => 1 + (level - 1) * 0.65;
export const buildingUpgradeCost = (kind: BuildingKind, level: number) => Math.ceil(BUILDINGS[kind].cost * (0.55 + level * 0.24));
