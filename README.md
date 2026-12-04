> [!WARNING]
> This software is vibe coded, untested, and used entirely at your own risk.

> [!NOTE]
> This project has no association with Silhouette, the company that makes the Cameo. It is not affiliated with, endorsed by, or supported by Silhouette.

# Silhouette — Cut & Crease

Two reusable libraries and a static browser app for the **Silhouette Cameo 5 Alpha**. Import a DXF, position it on a sheet, choose a material preset, and send a job directly from Chrome over Bluetooth. Files stay in your browser; no backend is required.

- Pure red (`#FF0000`) cuts with the AutoBlade in holder 1.
- Pure blue (`#0000FF`) creases with the embossing tool or draws with a pen in holder 2. Choose **Blue-path tool → Pen · draw** on Material to use the pen; red paths still cut. A blue-only DXF runs without blade setup.
- Pure black (`#000000`) draws automatically with a pen in holder 2, before red cuts by default. DXF indexed black/white (ACI 7), including ByLayer and ByBlock inheritance, also counts as black. Explicit true-colour white and near-black are ignored.
- All other colours are ignored.
- Supports 12 × 12″ and 12 × 24″ mats, configurable sheet sizes, and either operation order.

## Monorepo packages

This repository uses npm workspaces. The two libraries are plain JavaScript ES modules with MIT licences; neither depends on the web app or its presets. Package names below are workspace names, not published npm releases. Run `scripts/pack-libraries.sh` to create installable library archives in `artifacts/`.

| Location | Package | Responsibility |
| --- | --- | --- |
| `packages/silhouette` | `@cut-and-crease/silhouette` | Cameo 5 Alpha Web Bluetooth connection, acknowledged writes, buffering, readiness checks, pause/resume and activity logs |
| `packages/dxf` | `@cut-and-crease/dxf` | DXF parsing, positioning, path optimisation, Silhouette job compilation and optimised DXF export |
| `apps/web` | `@cut-and-crease/web` | Static wizard, visualisation, consent, material presets and sheet sizes |

The DXF package works in Node.js and browser bundles. The communication package requires Web Bluetooth for hardware; its `DryRunCameo` simulator also works in Node.js. Device support is currently limited to the Cameo 5 Alpha protocol tested in this project.

Library usage in a workspace consumer or a project with the packed libraries installed:

```js
import {parseDXF, compileJob, exportDXF, OPTIMISATIONS} from '@cut-and-crease/dxf';
import {DryRunCameo} from '@cut-and-crease/silhouette';

const drawing = parseDXF(dxfText);
const settings = {
  name: 'My material',
  cut: {tool: 1, force: 15, speed: 30, depth: 4, passes: 1},
  crease: {tool: 2, force: 33, speed: 30, passes: 2}
};
const job = compileJob(drawing, {
  mat: '12x12', sheetWidth: 300, sheetHeight: 300,
  x: 10, y: 10, rotation: 0, order: 'crease-first',
  prepareTracking: false,
  optimisations: Object.fromEntries(OPTIMISATIONS.map(name => [name, true]))
}, settings);
const optimisedDXF = exportDXF(job);
const device = new DryRunCameo();
await device.connect();
device.batchLimit = 'tool';
await device.run(job, (fraction, label, detail) => console.log(label, detail.phase));
device.disconnect();
```

`dxfText` is the source file's text. Coordinates and sheet dimensions use millimetres; placement is measured from the top-left. `parseDXF(text, 'mm')` or `'inch'` overrides file units. `compileJob` validates tool settings and material bounds and returns ordered paths plus transmission steps. `exportDXF` exports each path once, without tool settings or repeated passes. Lower-level exports include `optimisePaths`, `joinCreasesThroughCuts`, `bounds`, `positioned`, `previewSegments`, `operationCount` and `MATS`.

For hardware, use `CameoBluetooth` instead of `DryRunCameo`, call `connect()` from a browser user action, and attend the machine. `run(job, onProgress)` reports sending, waiting, confirmed completion and failure. `pause()` and `resume()` control transmission; they cannot stop buffered motion. The library does not provide the web app's consent or resume-confirmation UI: consumers must supply their own controls. `device.log` contains activity events. Buffering is explicit: leave `batchLimit` unset for one operation at a time, or set it to `'tool'` to queue each tool phase.

The communication package ships its polling worker as `@cut-and-crease/silhouette/poll-worker.js`. Bundlers must preserve the worker URL or copy that asset beside the bundled module, as this repo's build does. Without an available worker, polling falls back to the page timer. Hardware APIs are only accessed when connecting or running, so importing either library does not request a device.

Each package has its own tests; the root suite also checks integration and installs packed libraries in an isolated temporary consumer. Shared DXF fixtures remain in `test-files/`; capture-analysis tools remain in `scripts/`.

## Run locally

Requires Node.js 22 or newer and Chrome. Python 3 is needed only for capture-analysis utilities.

```bash
bash scripts/setup.sh
bash scripts/build.sh
bash scripts/serve.sh
```

Open [localhost:4173](http://127.0.0.1:4173) in Chrome. Bluetooth requires HTTPS or localhost; opening the HTML file directly is not supported. Rebuild and refresh after changing the app or its presets. Pass `--dry-run` to `scripts/serve.sh` to automatically connect to a simulated Cameo and run the whole wizard without hardware. The local server enables this mode only for the pages it serves; GitHub Pages builds use the real device.

## Use

1. Close Silhouette Studio and connect the Cameo in Chrome.
2. Select a material. Black paths automatically use the pen; select the blue-path tool (emboss or pen) for blue paths. Pen settings are independent of crease settings and start at force 1, speed 2 and one pass. Its default mat and sheet size are selected automatically and can be changed. Tracking preparation is enabled by default: before the job, it uses the observed 279.8 mm feed-and-return cycle to help roller grip and repeat-pass alignment. This is not obstruction detection; keep space clear in front of and behind the machine. Uncheck it to skip preparation.
3. Import a DXF or try the included colour test or eight-compartment box. Position the drawing with the mat preview; keep active paths at least 3 mm inside the sheet edges.
4. On Preview, select the operations to run. Uncheck Crease blue (or Draw blue in blue pen mode) and Draw black for a cut-only job. Placement checks, playback, DXF export and transmission use the selected paths at their arranged positions. Each new drawing starts with all its operations selected. Automatic optimisation joins touching paths and starts the job nearest the top-left corner. It chooses subsequent paths, including after a tool change, from the tool’s current endpoint, can reverse open paths, and chooses nearby entry vertices on closed shapes. Collinear moves receive a small preference, with horizontal moves favoured. Repeat passes reverse direction to avoid return trips. Each optimisation has its own checkbox, enabled by default. Turn all of them off to preserve the original path order within each operation group. Continuous repeat creasing keeps the emboss tool down while traversing each path back and forth for the selected number of passes; cuts retain separate passes. Cut-line joining is enabled by default when creasing first: short red sections can connect blue creases without lifting, and added creasing appears in teal. Turn this off independently if desired. Preview controls provide reset, rewind, previous operation, play/pause, next operation and fast forward; animation speed is illustrative.
5. Load the mat, check the tools and settings, acknowledge the risk, and run the job.

Pen paths use separate lifted passes and never use cut-line crease joining or continuous crease passes, so those options cannot add ink strokes. Preview and activity show pen operations as **draw**, and review identifies the pen in holder 2. Optimised DXF exports preserve black pen geometry and blue geometry; select the pen in Studio when using an exported file.

The Preview screen can download an optimised DXF for other software. It contains millimetre-scale red/blue/black polylines in the chosen order, including joins, selected entry points and added crease connections. Ignored geometry is omitted. Each path is exported once: configure passes and tools in Studio. Buffering, tracking preparation and continuous repeat-pass execution cannot be encoded; Studio may reorder imported paths.

Click an earlier step heading, use the wizard’s Back button, or use browser Back/Forward to revisit screens. Choose **Start dry run** on Connect to explore the complete workflow without hardware. Rotation and centring are available; drawings retain their imported size. Scroll to pan the mat and pinch to zoom.

Machine Activity highlights outstanding paths and marks operations complete when the Cameo reports ready. It does not estimate exact tool position or which buffered path is moving. Activity logs include the build, job settings, send/wait timings, batch completion and polling timer mode. A worker runs the polling timer to reduce background-tab delays; browser and operating-system suspension can still interrupt progress.

Buffering is enabled by default: send all operations for the current tool, then wait for the Cameo to report ready before switching tools. Setup, tracking preparation and return-to-origin remain separate. Bluetooth writes remain sequential and acknowledged. Disable buffering to wait after every operation. The activity view highlights all unconfirmed operations; it cannot identify which queued operation is physically moving.

To redo part of an old job, reopen its DXF with the original placement and settings. In Preview, tap a path or use **First operation** to select a pass. **Reset to beginning** restores the full job. Starting from a later operation still runs the configured mat preparation and selects the correct tool. After a run, **Preview job again** reopens the current drawing.

**Pause sending** prevents additional operations from being sent after the current transmission, but cannot retract queued work. The whole current cut, crease or draw phase may finish before the pause takes effect. If the Cameo reports paused during a job, the app holds further operations, monitors its status and keeps sent work unconfirmed until the machine reports ready twice. Time spent paused does not use the readiness timeout. Once buffered work finishes, tap a confirmed path in the run preview or use the Resume point slider to choose a whole operation to repeat. The slider also lets you choose between overlapping passes. **Reset to pause point** restores the original next step. Confirm **Resume sending** to continue through the rest of the job with the tool settings for each operation. The activity log records app pause and resume requests separately from device status changes. Use the Cameo’s physical pause button to stop movement already buffered in the machine.

## Presets

Each file in `apps/web/materials/` defines a material. Each file in `apps/web/material-sizes/` defines a sheet size. Edit these YAML files and rebuild to update the app. Adjusting settings in the interface does not change the preset files.

Material fields:

```yaml
id: my-paper
name: My paper
mat: 12x12
size: a4
cut:
  tool: 1
  force: 20
  speed: 11
  depth: 2
  passes: 1
crease:
  tool: 2
  force: 33
  speed: 5
  passes: 2
pen:
  tool: 2
  force: 1
  speed: 2
  passes: 1
```

`pen` settings are optional for library consumers using emboss-only jobs. Pass `blueTool: 'pen'` to `compileJob` to draw blue geometry using `settings.pen`; the default is `blueTool: 'emboss'`. Black geometry automatically uses `settings.pen` without changing `blueTool`. `enabledOperations` accepts `'cut'`, `'crease'` (blue) and `'draw'` (black); all are enabled by default. Pen jobs require holder 2. Blue embossing and black drawing cannot run together because both tools need holder 2; run them separately or choose blue pen mode.

Generated pen jobs have been checked in simulation but still need an attended hardware test.

Sheet-size fields:

```yaml
id: a4
name: A4
width_mm: 210
height_mm: 297
```

IDs must be unique within each folder.

## DXF support

Supports lines, polylines with bulges, circles, arcs, ellipses, 2D cubic Bézier splines, and nested block inserts. Splines are flattened before routing. Their paths use the same endpoint joining, closed-path entry selection, repeat-pass ordering and tool buffering as other geometry. Indexed, true, ByLayer, and ByBlock colours are resolved. Hidden and frozen layers are ignored.

Convert text, other spline types, array inserts, and 3D geometry to ordinary 2D paths before importing. Unsupported cut/crease/pen geometry produces an error. The example drawings use grey construction geometry so those annotations remain ignored. The job preview can show paths that reach the material edges. Running requires all cut and crease paths to sit at least 3 mm inside the sheet. Imports are limited to 10 MB and 200,000 vertices. Unitless files require selecting millimetres or inches when importing.

## Project scripts

All project commands are available in `scripts/`:

| Script | Purpose |
| --- | --- |
| `setup.sh` | Install application dependencies |
| `build.sh` | Build the static site in `dist/` |
| `serve.sh` | Serve the local preview |
| `test.sh` | Run workspace, standalone-package and capture-parser tests |
| `pack-libraries.sh` | Create installable archives of both libraries in `artifacts/` |
| `test-packages.sh` | Pack both libraries and test them in an isolated consumer project |
| `analyze-capture.sh` | Extract Silhouette data from a Bluetooth capture; requires Wireshark’s `tshark` |
| `setup-capture-tools.sh` | Install Python dependencies for fixture generation |
| `create-colour-test.sh` | Generate the DXF colour-test fixture |
| `check-server.sh` | Find the local preview process |

## GitHub Pages

In the repository’s **Settings → Pages**, select **GitHub Actions** as the deployment source. After enabling Pages, pushes to `main` test, build, and publish the app. You can also run the **Static workbench** workflow manually.

The build uses relative asset paths, so repository Pages URLs are supported. You can also host `dist/` on any static HTTPS host. No API keys or secrets are required.

## License

[MIT](LICENSE).
