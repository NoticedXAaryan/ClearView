# Orders demo

A synthetic example for following one feature from a screen to its data. It has no dependencies and no real data.

## Get running

```bash
node bin/clearview.mjs flows -c examples/orders/clearview.config.mjs
node bin/clearview.mjs serve -c examples/orders/clearview.config.mjs
```

The first command starts the demo, records the journeys and stops it again. To run it yourself, use `npm run start`.

## How an order is shown

The store opens `/orders/:id`. Its page asks the SDK for the order, the service answers `GET /api/orders/:id`, and the shared badge shows the status. The admin app uses the same badge and never sends that request. See `packages/ui/src/status-badge.js` and [the failure guide](docs/failures.md).
