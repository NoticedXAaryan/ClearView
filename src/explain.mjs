// Plain-language explanations for every kind of finding. Used by the gallery's Simple mode, HEALTH.md and
// `clearview explain`, so someone with no technical background can follow what was found and why it matters.
export const EXPLAIN = {
  http: { title: 'Page error', plain: 'The server answered with an error instead of the page.', why: 'Visitors see an error page or nothing at all.' },
  'error-screen': { title: 'Shows an error message', plain: 'The page loaded but displays an error such as "not found" or "something went wrong".', why: 'People hit a dead end.' },
  navigation: { title: 'Did not load', plain: 'The page did not finish loading in time.', why: 'It may be broken, very slow or blocked.' },
  auth: { title: 'Sign-in problem', plain: 'The page needs a signed-in user, and signing in did not work for this check.', why: 'We could not see the real page; check the test account.' },
  redirect: { title: 'Sends you elsewhere', plain: 'Opening this address takes you to a different page.', why: 'Usually fine, but old links may land somewhere unexpected.' },
  overflow: { title: 'Wider than the screen', plain: 'Part of the page sticks out past the edge, so people have to scroll sideways.', why: 'Feels broken on phones.' },
  script: { title: 'Code crashed', plain: 'Some of the page’s code failed while it ran.', why: 'Buttons or sections may not work.' },
  console: { title: 'Error messages behind the scenes', plain: 'The browser logged errors while showing this page.', why: 'Often harmless, sometimes the first sign of a bug.' },
  request: { title: 'Something failed to load', plain: 'The page asked the server for data or files and some requests failed.', why: 'Parts of the page may be missing or empty.' },
  slow: { title: 'Slow to show up', plain: 'The main content took a long time to appear.', why: 'People leave slow pages; aim for under 2.5 seconds.' },
  'layout-shift': { title: 'Content jumps around', plain: 'Things move after the page appears, for example when an image loads.', why: 'People tap the wrong thing or lose their place.' },
  heavy: { title: 'Heavy page', plain: 'The page downloads a lot of data.', why: 'Slow on mobile data and costs visitors money.' },
  a11y: { title: 'Hard to use for some people', plain: 'An accessibility check found something that blocks people using screen readers, keyboards or low vision.', why: 'Everyone should be able to use the product, and it is often a legal requirement.' },
  content: { title: 'Page basics missing', plain: 'Something every page should have (a title, a language, a mobile setting) is missing.', why: 'Affects search results, sharing and phones.' },
  'broken-link': { title: 'Broken link', plain: 'A link on this page leads to a page that does not exist or errors.', why: 'People click and hit a dead end.' },
  security: { title: 'Security setting missing', plain: 'The site is missing a protective setting that browsers use to block common attacks.', why: 'Makes some attacks easier; usually a small configuration change.' },
  secret: { title: 'Possible secret in the code', plain: 'Something that looks like a password or key is written into the project files.', why: 'Anyone who can read the code could use it. Move it to a private setting and change it.' },
  dependency: { title: 'Outdated building block', plain: 'A third-party package the project uses has a known security problem.', why: 'Attackers know about published problems; updating usually fixes it.' },
  coverage: { title: 'Page not checked', plain: 'This page exists in the code but Clear View did not capture it yet.', why: 'Problems there would go unnoticed.' },
  scenario: { title: 'Expected state missing', plain: 'With this sample data the page did not show the state the project expects, such as empty or failed.', why: 'People would see a blank or misleading page in that situation.' },
  precondition: { title: 'Page was not ready', plain: 'The content this page waits for did not appear, so the image may show something else.', why: 'Conclusions from this image could be wrong.' },
  expectation: { title: 'Step did not go as expected', plain: 'A recorded step finished, but something it was supposed to show or request was missing or different.', why: 'The journey may be broken for people too.' },
  stress: { title: 'Struggles under load', plain: 'When many requests arrive at once, this page slows down or fails.', why: 'Busy moments (a launch, an event) could take it down.' },
};

export const SCORE_HELP = {
  works: 'Pages that load without errors.',
  phone: 'Pages that fit a phone screen.',
  speed: 'Pages that show their content quickly.',
  access: 'Pages without serious accessibility problems.',
  security: 'Protective settings, secrets and package safety.',
  coverage: 'Pages in the code that were checked.',
};

export function explain(kind) { return EXPLAIN[kind] ?? { title: kind, plain: kind, why: '' }; }
