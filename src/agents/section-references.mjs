const blocks = 'https://ui.shadcn.com/view/new-york-v4/';
const flowbite = 'https://flowbite.com/blocks/';
const thumbnails = 'https://flowbite.s3.amazonaws.com/block-thumbnails/';

export const SECTION_REFERENCES = [
  ...[
    ['Dashboard overview', 'Dashboard', 'dashboard-01'],
    ['Collapsible navigation', 'Navigation', 'sidebar-07'],
    ['Two-column sign in', 'Forms', 'login-02'],
    ['Account registration', 'Forms', 'signup-01'],
  ].map(([name, section, id]) => ({ name, section, provider: 'shadcn/ui', url: blocks + id, frame: blocks + id })),
  ...[
    ['Hero sections', 'Hero', 'marketing/hero', 'marketing/hero'],
    ['Pricing comparisons', 'Pricing', 'marketing/pricing', 'marketing/pricing'],
    ['Feature sections', 'Features', 'marketing/features', 'marketing/feature'],
    ['Calls to action', 'Conversion', 'marketing/cta', 'marketing/cta'],
    ['Dashboard sidebars', 'Navigation', 'application/sidebars', 'application/sidenav'],
    ['Table headers', 'Tables', 'application/table-headers', 'application/table-headers'],
  ].map(([name, section, image, source]) => ({ name, section, provider: 'Flowbite', url: flowbite + source + '/', image: thumbnails + image + '.svg' })),
  ...[['Damaged Helmet', 'DamagedHelmet'], ['Water Bottle', 'WaterBottle']].map(([name, id]) => ({
    name, section: '3D assets', provider: 'Khronos sample assets',
    url: 'https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/' + id,
    image: 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/' + id + '/screenshot/screenshot.' + (id === 'WaterBottle' ? 'jpg' : 'png'),
  })),
];

export async function findPublicPatterns(query, request = fetch) {
  if (typeof query !== 'string' || !query.trim() || query.length > 120) throw new Error('Enter 1–120 characters to search for a section.');
  const url = new URL('https://wordpress.org/patterns/wp-json/wp/v2/wporg-pattern');
  url.search = new URLSearchParams({ search: query.trim(), per_page: '12', _fields: 'id,title,link' });
  const response = await request(url, { redirect: 'error', signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error('The WordPress Pattern Directory is unavailable. Try again or use a saved reference.');
  const patterns = await response.json();
  if (!Array.isArray(patterns)) throw new Error('Unexpected response from the pattern directory.');
  return patterns.slice(0, 12).flatMap((p) => /^https:\/\/wordpress\.org\/patterns\/pattern\/[a-z0-9%-]+\/$/i.test(p.link) && typeof p.title?.rendered === 'string'
    ? [{ name: p.title.rendered.replace(/&amp;/g, '&').replace(/&#8217;/g, '’').slice(0, 160), provider: 'WordPress.org', section: 'Pattern', url: p.link }] : []);
}
