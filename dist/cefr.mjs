import {assessed, sourced} from './cefr-data.mjs?v=levels-20261204';

const bands = {L:'A1–A2', M:'B1–B2', H:'C1–C2'};
const levelById = new Map();
const sourceById = new Map();
for (const [band, ids] of Object.entries(assessed)) {
  for (const id of ids) levelById.set(id, band);
}
for (const [id, level] of sourced) {
  sourceById.set(id, level);
  levelById.set(id, {A:'L', B:'M', C:'H'}[level[0]]);
}

export function levelFor(id) {
  return levelById.get(id) || 'U';
}

export function levelDescription(id) {
  if (sourceById.has(id)) return sourceById.get(id) + ' · EnglishCue';
  const band = levelFor(id);
  return band === 'U' ? 'Уровень уточняется' : bands[band] + ' · оценка';
}

export function levelCounts(cards) {
  const counts = {all:cards.length, L:0, M:0, H:0, U:0};
  for (const card of cards) counts[levelFor(card.id)]++;
  return counts;
}
