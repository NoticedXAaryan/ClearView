import { tone } from './tokens';

export function StatusBadge(status: string) {
  return { tag: 'span', class: tone(status), text: status };
}
