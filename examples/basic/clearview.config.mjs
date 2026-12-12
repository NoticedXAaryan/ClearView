// Basic example: a tiny demo product (server.mjs) with Next.js-style routes in app/, a sign-in, a flow and an
// infrastructure/database map. Run from the repo root:  pnpm example:basic  then  clearview serve -c examples/basic/clearview.config.mjs
const PORT = process.env.DEMO_PORT ?? '4455';
const base = `http://localhost:${PORT}`;

export default {
  name: 'Demo product',
  outDir: '.clearview',
  webServer: { command: `node server.mjs`, url: `${base}/api/health`, env: { PORT } },
  apps: [
    {
      name: 'Web',
      id: 'web',
      baseUrl: base,
      discover: { dir: '.', framework: 'next' },
      params: { id: '1' },
      public: ['/', '/pricing', '/about', '/login'],
      auth: 'demo',
      screens: [
        { name: 'Wide table (checks demo)', path: '/wide', auth: null, notes: 'Deliberately scrolls sideways and logs a console error.' },
      ],
    },
  ],
  auth: {
    // The demo password is public; real projects use { env: 'NAME' } or a git-ignored secrets file.
    demo: { type: 'form', loginUrl: `${base}/login`, username: 'demo@example.test', password: { env: 'DEMO_PASSWORD' } },
  },
  flows: [
    {
      name: 'Sign up',
      app: 'web',
      startPath: '/signup',
      description: 'Three-step sign-up; the video shows the step transitions.',
      trace: { routes: ['/signup', '/api/plans', '/api/plans/:tier'], phases: ['lookup', 'encode'] },
      run: async ({ step, click, sleep }) => {
        await step('Your name', { expect: [{ label: 'Name field is available', visible: '[data-step="1"] input' }] });
        await click([/^continue$/], 'Continue');
        await sleep(500);
        await step('Pick a plan', { expect: [{ label: 'Plan lookup ran', request: { route: '/api/plans', status: 200 }, phase: 'lookup' }, { label: 'Plan selection is visible', visible: '[data-step="2"] button' }] });
        await click([/starter/], 'Choose Starter');
        await sleep(500);
        await step('All set', { expect: [{ label: 'Selected plan was returned', request: { route: '/api/plans/:tier', status: 200 } }, { label: 'Welcome message is visible', visible: '[data-step="3"] p' }] });
      },
    },
  ],
  map: {
    databases: [
      { type: 'sql', dir: 'db/migrations', name: 'app database', dialect: 'postgres' },
      { type: 'prisma', file: 'db/schema.prisma', name: 'prisma schema' },
    ],
    infra: {},
  },
  review: { dir: 'clearview-review' },
};
