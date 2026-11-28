# Reference lab and asset generation

Open **Reference lab** to choose actual sections from the publisher’s site. Filter the catalog by section type. **Load online previews** displays shadcn/ui’s live blocks, Flowbite’s own category thumbnails and Khronos’s sample-model images. This preference persists in the browser. **Search WordPress.org** sends the entered search term to the public Pattern Directory from the local review server. Results open the original pattern page. Each card links to its source.

Select references, choose a target screen and use them for a design note, or choose **Create an asset**. Your selection stays available when you return to the lab in this browser. Check the publisher’s terms and the individual model licence if you intend to reuse the actual work.

## Use the assigned agent

Choose PNG image or GLB model, keep **Assigned agent** as the generator and describe the deliverable and acceptance check. Your connected agent receives the brief and selected source links. It can use its available image or 3D tools, then submit the finished file:

```sh
clearview assets import <task-id> ./output/asset.glb
```

A submitted asset appears on the Agent board for review. Images have inline previews, and both formats can be downloaded. Reopen the task to request a revision. Prior output files stay in the task’s asset directory.

## Use an installed ComfyUI model

Export a working image workflow from your local ComfyUI installation in API format. Identify a positive text node and a Save Image output node in that workflow. Add a named generator to your Clear View configuration:

```js
assets: {
  models: {
    illustration: {
      label: 'Local illustration workflow',
      type: 'comfyui',
      format: 'png',
      url: 'http://127.0.0.1:8188',
      workflow: './workflows/illustration-api.json',
      textNode: '6',
      outputNode: '9',
    },
  },
},
```

Select the generator when creating an asset. In the task, **Generate asset** queues the workflow. **Check generated result** retrieves its PNG. The CLI equivalents are `clearview assets generate <task-id>` and `clearview assets collect <task-id>`. The persisted job ID lets you collect after restarting Clear View. The adapter supplies your request as the positive text prompt. Reference links are available to the assigned agent; using them as image conditioning requires an appropriate workflow or adapter.

The workflow determines the checkpoint, sampler and other model settings. Clear View contacts the configured loopback server. Install and verify models in ComfyUI first. [ComfyUI server routes](https://docs.comfy.org/development/comfyui-server/comms_routes)

## Connect a custom local generator

A named model can provide `async generate({ task, brief, format })` and return a Node Buffer containing a PNG or binary glTF 2.0 asset. Set `format: 'glb'` for a 3D generator. The function runs only when a person or CLI invocation requests generation. It receives the selected URLs in `task.links`. Only model IDs, labels and formats are sent to the gallery. Output is capped at 64 MB and stored in `clearview-review/assets/<task-id>/`.

Generation uses an exclusive per-task lock. If the process exits abruptly, inspect the PID in the task’s `.generating` file and the model runner’s queue before clearing an abandoned lock. A queued ComfyUI job can still finish after the review server closes.
