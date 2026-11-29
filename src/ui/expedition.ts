import { BOONS, DIFFICULTIES, WAVES } from '../config';
import type { Boon, Difficulty } from '../config';
import { ACHIEVEMENTS } from '../game/expedition';
import type { Achievement } from '../game/expedition';
import type { Archive, Result } from '../game/storage';
import { icon } from './icons';

const difficultyEntries = Object.entries(DIFFICULTIES) as [Difficulty, typeof DIFFICULTIES[Difficulty]][];

export const formatNumber = (value: number) => Math.floor(value).toLocaleString('ja-JP');

export function difficultyPicker(chosen: Difficulty) {
  return `<fieldset class="difficulty-picker"><legend class="setting-label">難易度</legend><div class="difficulty-options">
    ${difficultyEntries.map(([id, data]) => `<label><input type="radio" name="difficulty" value="${id}" ${chosen === id ? 'checked' : ''} aria-describedby="difficulty-description"><span>${data.name}</span></label>`).join('')}
    </div><p class="setting-help" id="difficulty-description">${DIFFICULTIES[chosen].description}</p></fieldset>`;
}

export function boonCards(choices: readonly Boon[], wave: number) {
  return `<p>第${wave}波の防衛報酬を1つ選びます。</p><div class="boon-cards">
    ${choices.map(id => {
      const data = BOONS[id];
      return `<button type="button" class="boon-card ${data.permanent ? 'is-permanent' : ''}" data-action="choose-boon" data-value="${id}">
        ${icon(data.icon)}<small>${data.permanent ? '遠征中ずっと有効' : '即時報酬'}</small>
        <strong>${data.name}</strong><span>${data.description}</span>
      </button>`;
    }).join('')}</div>`;
}

function recordText(record: Result | undefined) {
  if (!record) return '<span class="muted">—</span>';
  return `<strong>${record.victory ? 'クリア' : `第${record.wave}波`}</strong><small>${formatNumber(record.score)} 点</small>`;
}

export function journal(archive: Archive | null, unlocked: ReadonlySet<Achievement>) {
  const records = archive?.records ?? [];
  return `<table class="record-table">
    <caption>難易度別の最高記録</caption>
    <thead><tr><th scope="col">難易度</th><th scope="col">キャンペーン</th><th scope="col">深層防衛</th></tr></thead>
    <tbody>${difficultyEntries.map(([id, data]) => `<tr><th scope="row">${data.name}</th>
      <td>${recordText(records.find(item => item.difficulty === id && item.mode === 'campaign'))}</td>
      <td>${recordText(records.find(item => item.difficulty === id && item.mode === 'endless'))}</td></tr>`).join('')}</tbody>
    </table>
    <h3 class="award-heading">実績 <span>${unlocked.size} / ${Object.keys(ACHIEVEMENTS).length}</span></h3>
    <ul class="award-list">${Object.entries(ACHIEVEMENTS).map(([id, data]) => {
      const earned = unlocked.has(id as Achievement);
      return `<li class="${earned ? 'is-earned' : ''}">${icon(data.icon)}<span><strong>${data.name}</strong><small>${data.description}</small></span><b>${earned ? '解除済み' : '未解除'}</b></li>`;
    }).join('')}</ul>`;
}

export function waveLabel(mode: Result['mode'], wave: number) {
  return mode === 'endless' ? `第${wave}波` : `${wave} / ${WAVES.length}`;
}
