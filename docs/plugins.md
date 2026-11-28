# Plugins

A plugin is a plain object, or a module whose default export is one. List plugins in the config:

```js
plugins: ['./clearview-brand-check.mjs', 'clearview-plugin-something', { name: 'inline', afterBuild: () => {} }],
```

## Hooks

```js
export default {
  name: 'brand-check',

  // Add findings to each captured screen. Return an array of { kind, severity, message }.
  checkScreen: async ({ page, screen, device, shot, config }) => {
    const usesBrandFont = await page.evaluate(() => getComputedStyle(document.body).fontFamily.includes('Inter'));
    return usesBrandFont ? [] : [{ kind: 'brand', severity: 'warn', message: 'Body text is not using the brand font' }];
  },

  afterCapture: async ({ manifest, config }) => {},
  afterBuild: async ({ outDir, config }) => {},

  // New CLI commands: `clearview sync-linear`
  commands: {
    'sync-linear': async ({ config, args, options }) => { /* … */ return 0; },
  },
};
```

New finding kinds show their `kind` as the title. To give them plain-language text, describe them in your plugin's README; a future version will let plugins register explanations.

## Ideas

- Framework discovery for routers Clear View does not know yet.
- Brand and design-token checks (fonts, colours, spacing).
- Exporting notes to GitHub Issues, Linear or Jira (only on an explicit command).
- Lighthouse or WebPageTest runs for deeper performance data.
