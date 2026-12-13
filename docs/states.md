# One address, many states

A page can show a form, a spinner, a dialog, an error and a retry without its address changing. Clear View can record each of these as its own state, with the controls it held and what led to the next one.

## Try it

This example needs no server. From the repository root:

```sh
node bin/clearview.mjs flows --observe --flow "Fail and retry" --scenario busy -c examples/service-desk/clearview.config.mjs
node bin/clearview.mjs project diagnose fail-and-retry--busy --query continue -c examples/service-desk/clearview.config.mjs
node bin/clearview.mjs serve -c examples/service-desk/clearview.config.mjs
```

The second command answers “Which Continue button failed after the retry, what changed, and what should I check next?” Three different Continue buttons appear in that journey. In the gallery, open **Journeys → Fail and retry → States** and choose **Go to this state**. An agent gets the same answer from `clearview_project` with `op: "diagnose"`.

## Turn it on

```sh
clearview flows --observe       # every journey
clearview capture --observe     # every screen
```

Or per journey or app:

```js
flows: [{
  name: 'Checkout', app: 'shop', startPath: '/checkout',
  observe: { declared: ['cart', 'payment', 'failed', 'done'] },
  run: async ({ step, click }) => {
    await click('Pay');
    await step('Paid', { expect: [{ state: 'done', withinMs: 5000 }] });
  },
}]
```

Recording is off unless you ask for it. Clear View only watches. It never clicks, types or changes the page.

| Option | Meaning | Default |
|---|---|---|
| `declared` | State names this journey should show | none |
| `keys`, `itemKeys` | Attributes that name a control or a row | `data-cv-key`, `data-testid` · `data-cv-item` |
| `ignore`, `include` | Selectors to leave out, or whose text counts as a change | none |
| `images` | Save an image of each state | `true` |
| `maxObservations`, `maxImages`, `maxBytes` | Limits. Anything left out is counted and shown | see `src/capture/observe/recorder.mjs` |

## Name what matters

Without any markers, states are told apart by their visible controls, headings and dialogs. Markers make names stable. All are optional.

| Attribute | Use |
|---|---|
| `data-cv-state="failed"` | Names the state a region shows |
| `data-cv-key="retry"` | Names a control. An existing `data-testid` also works |
| `data-cv-item="order-7"` | Tells repeated rows apart. Use an ID, never a person's name |
| `data-cv-region="cart"` | Names a part of the page |
| `data-cv-source="src/Cart.tsx:20"` | Says which file made an element |

## Read the result

- A **state** is a kind of screen. An **observation** is one visit to it. Returning to a form gives a second observation of the same state.
- **Never seen** lists declared names that did not appear. A percentage is shown only against names you declared.
- An element is followed between runs only when it has a key, or a unique name. Otherwise it is marked as belonging to this run only. Twins without keys are never guessed apart.
- A transition marked **direct** happened in the same browser task as the action. Anything later is only an order of events. A request that finished before a change may not have caused it.
- A source location is a fact when the page or its development build names the file. Other matches are listed as candidates.
- A service handler is said to have run only when an imported trace proves it. See [Understand a project](explore.md).

An image is kept only if the page showed the same state before and after it was taken. A very short state can be recorded without an image, and says so.

State expectations read the live page even after an observation or data limit is reached. A step without a saved observation does not link to the last recorded state. If Clear View cannot inspect the current page, the check is marked unavailable.

An accessible label change can create a new observation without replacing the control. Controls inside separate frames and reloaded documents have separate instance IDs. Older recordings are still readable. Record both sides again with the same version before comparing state IDs across the update.

## Privacy

Masked headings and SVG titles are excluded from derived dialog and icon names. Existing recordings are unchanged. If a previous run included sensitive headings, review its saved metadata before sharing it and make a fresh recording.

Typed values, keystrokes and page HTML are never saved. Regions in `capture.mask` are covered in images, and their text, keys and names are left out of the record. Address values that look like tokens are removed. Names and keys outside covered regions are saved, so cover any region that shows personal details.

## Cost

Measured on Windows 11 with an i7-13620H and Chromium 159, 40 clicks per page. The table shows the time from a click to the next painted frame, at the 95th percentile.

| Page | Off | On |
|---|---|---|
| Small page | 16 ms | 16 ms |
| 10,000 nodes | 17 ms | 23 ms |
| 2,000 controls | 18 ms | 56 ms |
| Text updating every frame | 17 ms | 16 ms |

Repeat it with `node scripts/bench-states.mjs`. Do not use an observed run to measure your app's speed.

## Limits

- Canvas drawings, closed components, other sites' frames and rows that are not rendered are reported as boundaries. Their contents are unknown.
- The last five recordings of each journey are kept.
- See [Compatibility](compatibility.md) for browsers, frameworks and platforms.

## Upgrade and go back

Older captures and notes open as before. Journeys recorded before this feature show **State detail unavailable for this run** with the command to record them again. To go back, remove `observe` from the config and delete `.clearview/states/`. Notes keep their text and lose only the link to the state. Older versions ignore the extra fields.
