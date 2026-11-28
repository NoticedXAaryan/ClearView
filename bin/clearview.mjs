#!/usr/bin/env node
import { main } from '../src/cli.mjs';

main().then((code) => { if (typeof code === 'number') process.exitCode = code; }).catch((error) => {
  console.error(`clearview: ${error.message}`);
  if (process.env.CLEARVIEW_DEBUG) console.error(error.stack);
  process.exitCode = 1;
});
