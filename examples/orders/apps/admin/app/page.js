import { StatusBadge } from '@orders/ui';

// Admin shows the shared badge in a legend. It does not read orders.
export default function StatusLegend() {
  const section = document.createElement('section');
  section.innerHTML = '<h1>Status legend</h1>';
  section.append(...['packed', 'shipped', 'failed'].map((status) => StatusBadge(status)));
  return section;
}
