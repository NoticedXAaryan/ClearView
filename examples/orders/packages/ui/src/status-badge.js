import { toneFor } from './tones.js';

export function StatusBadge(status) {
  const badge = document.createElement('span');
  badge.className = `badge ${toneFor(status)}`;
  badge.textContent = String(status);
  return badge;
}
