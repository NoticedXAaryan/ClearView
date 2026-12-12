# Service desk demo

A synthetic self-service desk that never changes its address. Loading, choices, details, a dialog, a failed request, a retry and a countdown all happen at `/desk`. It needs no server and has no real data.

## Get running

```bash
node bin/clearview.mjs flows -c examples/service-desk/clearview.config.mjs
node bin/clearview.mjs serve -c examples/service-desk/clearview.config.mjs
```

Open **Journeys**, choose a journey, then **States**. `expected-states.json` lists what each journey must show. It is written by hand and checked by the tests.
