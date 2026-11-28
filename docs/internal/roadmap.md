# Roadmap

## Next
- Brand: extend the layered-screen mark into a full icon set and social preview.
- Agent setup: detect and verify connections that the user has configured and add a guided first-run experience.
- Reference discovery: add optional provider adapters to find results inside the workspace. Start with approved provider interfaces and expand as access and quality justify it.
- Reference quality: return a short, deduplicated list with source links and why each pattern fits the request. Suggest concrete component changes with accessibility and design-system considerations. Keep changes behind the existing human review flow.
- Visual diff: compare a screen with its previous capture and show what changed on the "Ready to check" card.
- Backend evidence: consider optional span correlation with a project's own tracing tools for work beyond the request boundary.
- More route discovery: Remix/React Router v7 file routes, SvelteKit, Nuxt, Astro, Angular.
- Interactive states: capture hover/open-menu/modal states declared in config.
- GitHub integration plugin: turn notes into issues and link pull requests back to tasks (only on explicit command).
- Hosted review: optional `clearview serve --share` through a tunnel the user controls.

## Later
- Figma and Penpot import of design frames to compare with live screens.
- Lighthouse plugin for deeper performance audits.
- Watch mode: recapture changed routes when files change.

## Not planned
- A cloud service run by us, telemetry, or anything that sends user data off their machine by default.
- Recreating other products' designs; references are inspiration only.
