# ws-scrcpy Android-only, hub-ready: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn ws-scrcpy into an Android-only server that can sit safely behind the hub: no iOS code, bindable to 127.0.0.1, no open WebSocket relay by default, and devtools links that survive a `/n/<node>` path prefix.

**Architecture:** This is step 1 of four in the design. It changes only this repo. The server keeps its existing actions and multiplexer channels for Android; iOS modules, flags and dependencies are deleted. Three small server changes prepare for step 2, where the hub forwards `/n/<node>/**` to this server with the prefix stripped and adds an `X-Forwarded-Prefix: /n/<node>` header.

**Tech Stack:** TypeScript 4.7 (ES5 target, commonjs), webpack 5 with `ifdef-loader`, Node 24, `ws` 8, Express 4. Unit tests: Node's built-in `node:test` run through the existing `ts-node` dev dependency.

**Spec:** `docs/superpowers/specs/2026-12-17-unified-hub-node-design.md` (sections "Changes to the existing projects → ws-scrcpy" and "Order of work", step 1).

## Global Constraints

- Work on a new branch `feature/android-only` created from `feature/multi_servers` (the `label:serial` udids exist only there). Push to remote `fork_toantk238`, never to `origin` (upstream NetrisTV).
- ws-scrcpy must keep working standalone (`npm start`, its own device list page) after every task.
- Android features must not regress: stream, touch, keyboard, clipboard, rotate, screen power, file push, shell, file listing, devtools, multiple adb servers.
- No new runtime dependencies. Test-only tooling uses what is already in `devDependencies`.
- `npm run lint` passes and both `npm run dist:dev` and `npm run dist:prod` build at the end of every task.
- Header name for the path prefix is exactly `x-forwarded-prefix` (Node lower-cases header names).

## Review Focus

1. **An existing `config.yaml` still mentions iOS** (`runApplTracker`, `announceApplTracker`, or a `remoteHostList` entry with `type: ios` or `type: [android, ios]`): the server must start, ignore the iOS parts, and log one warning per ignored host entry. Test in Task 2.
2. **A forged or malformed `X-Forwarded-Prefix`** (`//evil.example`, `/n/../x`, `http://x`, empty, a value with spaces or `?`): it must be ignored, so debugger URLs fall back to the plain host. Tests in Task 4.
3. **Someone still using `remoteHostList` with `useProxy: true`** after `proxy-ws` is disabled: the client falls back to it only when the server does not multiplex, which never happens with this server; the README must say to set `allowWebsocketProxy: true` if they rely on it. Docs in Task 5.
4. **`npm ci` on Linux** must no longer try to build `ios-device-lib` or install Appium: `package-lock.json` must contain neither. Checked in Task 1.
5. **Old bookmarked links** such as `#!action=stream-qvh&udid=…` must land on the device list, not a blank page or exception. Manual check in Task 5.

---

### Task 1: Delete iOS support

**Files:**
- Delete: `src/server/appl-device/` (whole directory), `src/app/applDevice/` (whole directory), `src/app/player/MjpegPlayer.ts`, `src/app/player/MsePlayerForQVHack.ts`, `src/server/mw/MjpegProxyFactory.ts`, `src/common/WDAMethod.ts`, `src/common/WdaStatus.ts`, `src/common/ProductType.ts`, `src/types/ApplDeviceDescriptor.d.ts`, `src/types/MessageRunWdaResponse.ts`, `src/types/ParamsWdaProxy.d.ts`, `typings/appium-base-driver/`, `typings/appium-support/`, `typings/appium-xcuitest-driver/`, `typings/node-mjpeg-proxy/`, `scripts/setup-appium.js`
- Modify: `src/server/index.ts:73-115` (remove the `INCLUDE_APPL` block and its `loadPlatformModulesPromises.push`)
- Modify: `src/app/index.ts:36-75` (remove the `INCLUDE_APPL` block)
- Modify: `src/app/client/HostTracker.ts:6,33,73,96-97` (drop the Appl tracker import, type union member, `'ios'` accept and `case 'ios'`)
- Modify: `src/app/client/BaseDeviceTracker.ts:96` (accept only `'android'`)
- Modify: `src/server/services/HttpServer.ts:82-86` (remove the `USE_WDA_MJPEG_SERVER` `/mjpeg/:udid` route)
- Modify: `src/server/Config.ts:23-27,42-44,151-157` (remove `runApplTracker`, `announceApplTracker` defaults and both Appl getters)
- Modify: `src/types/Configuration.d.ts` (`OperatingSystem = 'android'`; remove `runApplTracker`, `announceApplTracker`)
- Modify: `src/common/Action.ts` (remove `APPL_DEVICE_LIST`, `STREAM_WS_QVH`, `STREAM_MJPEG`, `PROXY_WDA`)
- Modify: `src/common/ChannelCode.ts` (remove `ATRC`, `WDAP`, `QVHS`)
- Modify: `src/common/ControlCenterCommand.ts` (remove `RUN_WDA`, `REQUEST_WDA`, the `method`/`args` fields and getters, and the `WDAMethod` import)
- Modify: `webpack/default.build.config.json`, `build.config.override.json` (remove `INCLUDE_APPL`, `USE_QVH_SERVER`, `USE_WDA_MJPEG_SERVER`)
- Modify: `package.json` (remove `ios-device-lib`, `node-mjpeg-proxy`, the `postinstall` script, the `config` block with `xcuitestDriverVersion`, and `optionalDependencies.appium`); regenerate `package-lock.json`

**Interfaces:**
- Consumes: nothing.
- Produces: `type OperatingSystem = 'android'` in `src/types/Configuration.d.ts`. `ControlCenterCommand` keeps `KILL_SERVER`, `START_SERVER`, `UPDATE_INTERFACES`, `CONFIGURE_STREAM` and getters `getType`, `getPid`, `getUdid`, `getId`, `getData`.

- [ ] **Step 1: Create the branch**

```bash
git switch feature/multi_servers && git switch -c feature/android-only
```

- [ ] **Step 2: Delete the iOS files and edit the files listed above**

If `tsc` reports a remaining importer that is not listed, it is iOS-only by construction; remove the reference, not the Android code around it.

- [ ] **Step 3: Regenerate the lock file**

Run: `npm install`
Expected: completes with no `ios-device-lib` native build and no Appium download.

- [ ] **Step 4: Verify nothing iOS remains**

Run: `grep -rnE "INCLUDE_APPL|USE_QVH_SERVER|USE_WDA_MJPEG_SERVER|applDevice|appl-device|WDAMethod|WdaStatus|ProductType|QVHack|Mjpeg|appium" src webpack typings scripts package.json build.config.override.json`
Expected: no output.

Run: `grep -cE '"(ios-device-lib|node-mjpeg-proxy|appium)"' package-lock.json`
Expected: `0`

- [ ] **Step 5: Type-check, lint and build**

Run: `npx tsc --noEmit -p . && npm run lint && npm run dist:dev && npm run dist:prod`
Expected: all four succeed with no errors.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "refactor!: remove iOS support; ws-scrcpy is Android-only"
```

---

### Task 2: Test harness, legacy-config tolerance, and bind address

**Files:**
- Modify: `package.json` (`"test"` script)
- Create: `test/config.test.ts`
- Modify: `src/types/Configuration.d.ts` (`ServerItem.host?: string`; `HostsItem.type: string | string[]` to accept legacy files)
- Modify: `src/server/Config.ts` (`parseServerItem` becomes `public static`, copies `host`; `getHostList` drops non-android types with a warning)
- Modify: `src/server/services/HttpServer.ts:130` (listen on `serverItem.host` when set)
- Modify: `config.example.yaml` (fix the stray `;` by removing the iOS lines; add a commented `host: 127.0.0.1` example under `server`)

**Interfaces:**
- Consumes: `OperatingSystem` from Task 1.
- Produces:
  - `Config.parseServerItem(config?: Partial<ServerItem>): ServerItem` (public static), returning `host` unchanged when given, absent when not.
  - `new Config(fullConfig: Required<Configuration>)` stays the constructor tests use.
  - `config.getHostList(): HostItem[]` returns only `type: 'android'` entries.
  - npm script `test`: runs every `test/**/*.test.ts`.

- [ ] **Step 1: Add the test script**

```json
"test": "cross-env TS_NODE_TRANSPILE_ONLY=1 node --require ts-node/register --test \"test/**/*.test.ts\""
```

- [ ] **Step 2: Write the failing tests in `test/config.test.ts`**

Use `import { test } from 'node:test'` and `import assert from 'node:assert/strict'`. Build a full config with a helper `full(partial)` that fills every `Required<Configuration>` key with an empty default (`server: []`, `remoteHostList: []`, `adbServers: []`, booleans `true`).

```ts
test('parseServerItem keeps host', () => {
    assert.equal(Config.parseServerItem({ port: 8000, host: '127.0.0.1' }).host, '127.0.0.1');
});
test('parseServerItem leaves host unset by default', () => {
    assert.equal('host' in Config.parseServerItem({ port: 8000 }), false);
});
test('getHostList drops ios entries', () => {
    const c = new Config(full({ remoteHostList: [
        { type: 'ios', secure: false, hostname: 'a', port: 1 },
        { type: ['android', 'ios'], secure: false, hostname: 'b', port: 2 },
    ] as any }));
    assert.deepEqual(c.getHostList().map((h) => [h.hostname, h.type]), [['b', 'android']]);
});
test('legacy runApplTracker key is accepted', () => {
    assert.doesNotThrow(() => new Config(full({ runApplTracker: true } as any)));
});
```

- [ ] **Step 3: Run and see them fail**

Run: `npm test`
Expected: FAIL — `parseServerItem` is private/has no `host`, and `getHostList` returns the `ios` entries.

- [ ] **Step 4: Implement**

`getHostList` logs `console.warn('[Config] ignoring remoteHostList entry for unsupported type "<type>" (<hostname>:<port>)')` once per dropped type. `HttpServer` calls `server.listen(port, serverItem.host, cb)` when `host` is set, else the current `server.listen(port, cb)`.

- [ ] **Step 5: Run the tests**

Run: `npm test`
Expected: 4 passing.

- [ ] **Step 6: Check the bind address by hand**

Write `/tmp/ws.yaml` containing `server: [{ port: 8000, host: 127.0.0.1 }]`, run `npm run dist:dev && WS_SCRCPY_CONFIG=/tmp/ws.yaml node dist/index.js`, then `lsof -nP -iTCP:8000 -sTCP:LISTEN`.
Expected: the listener shows `127.0.0.1:8000`, not `*:8000`.

- [ ] **Step 7: Lint, build, commit**

```bash
npm run lint && npm run dist:prod
git add -A && git commit -m "feat(server): bind address option, ignore legacy iOS config, add unit tests"
```

---

### Task 3: Make the open WebSocket relay opt-in

**Files:**
- Create: `src/server/mw/topLevelMws.ts`
- Create: `test/topLevelMws.test.ts`
- Modify: `src/server/index.ts:15` (build `mwList` with `topLevelMws(config.allowWebsocketProxy)`)
- Modify: `src/types/Configuration.d.ts` (`allowWebsocketProxy?: boolean`)
- Modify: `src/server/Config.ts` (default `allowWebsocketProxy: false`; getter `allowWebsocketProxy: boolean`)

**Interfaces:**
- Consumes: `new Config(...)` and the `full()` test helper pattern from Task 2.
- Produces: `topLevelMws(allowWebsocketProxy: boolean): MwFactory[]` in `src/server/mw/topLevelMws.ts`; `Config#allowWebsocketProxy: boolean`.

- [ ] **Step 1: Write the failing tests**

```ts
test('relay off by default', () => {
    assert.equal(new Config(full({})).allowWebsocketProxy, false);
});
test('relay excluded when off', () => {
    const list = topLevelMws(false);
    assert.equal(list.includes(WebsocketProxy), false);
    assert.equal(list.includes(WebsocketMultiplexer), true);
});
test('relay included when on', () => {
    assert.equal(topLevelMws(true).includes(WebsocketProxy), true);
});
```

Put the first test in `test/config.test.ts`, the others in `test/topLevelMws.test.ts`. Move the `full()` helper to `test/helpers.ts` so both files share it.

- [ ] **Step 2: Run and see them fail**

Run: `npm test`
Expected: FAIL — `topLevelMws` does not exist, `allowWebsocketProxy` is `undefined`.

- [ ] **Step 3: Implement `topLevelMws` and the config key**

`WebsocketProxyOverAdb` (Android `proxy-adb`) is registered elsewhere and must stay registered regardless of this flag.

- [ ] **Step 4: Run the tests**

Run: `npm test`
Expected: all passing.

- [ ] **Step 5: Lint, build, commit**

```bash
npm run lint && npm run dist:prod
git add -A && git commit -m "feat(server)!: disable proxy-ws relay unless allowWebsocketProxy is set"
```

---

### Task 4: Devtools links honour `X-Forwarded-Prefix`

**Files:**
- Create: `src/server/goog-device/publicBase.ts`
- Create: `test/publicBase.test.ts`
- Modify: `src/server/goog-device/mw/RemoteDevtools.ts:15-25` (pass `publicBase(host, request.headers['x-forwarded-prefix'])` as the `host` argument)

`AdbUtils.patchWebSocketDebuggerUrl` already builds `${host}/proxy-adb/<serial>/<remote>/<path>`, so feeding it `hub.example/n/lab` yields the right URL. `WebsocketProxyOverAdb` needs no change: the hub strips the prefix before forwarding, so the path it parses still starts with `/proxy-adb/`.

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: `publicBase(host: string, prefixHeader: string | string[] | undefined): string`.

- [ ] **Step 1: Write the failing tests**

```ts
test('no header → host', () => assert.equal(publicBase('h:8000', undefined), 'h:8000'));
test('valid prefix appended', () => assert.equal(publicBase('hub', '/n/lab-linux'), 'hub/n/lab-linux'));
test('trailing slash trimmed', () => assert.equal(publicBase('hub', '/n/lab/'), 'hub/n/lab'));
test('first of repeated headers', () => assert.equal(publicBase('hub', ['/n/a', '/n/b']), 'hub/n/a'));
for (const bad of ['', '/', '//evil.example', '/n/../x', 'http://x', 'n/lab', '/n/la b', '/n/lab?x=1', '/n/lab#x']) {
    test(`rejects ${JSON.stringify(bad)}`, () => assert.equal(publicBase('hub', bad), 'hub'));
}
```

- [ ] **Step 2: Run and see them fail**

Run: `npm test`
Expected: FAIL — module `publicBase` not found.

- [ ] **Step 3: Implement `publicBase`**

Accept the prefix only if it matches `^(\/[A-Za-z0-9._~-]+)+\/?$` and has no `.` or `..` segment; otherwise return `host` unchanged.

- [ ] **Step 4: Run the tests**

Run: `npm test`
Expected: all passing.

- [ ] **Step 5: Check by hand without a prefix**

With an Android phone that has Chrome open, run the server, open `#!action=devtools&udid=<label:serial>` from the device list, and click the bundled inspector link.
Expected: DevTools opens and shows the page, as before this change.

- [ ] **Step 6: Lint, build, commit**

```bash
npm run lint && npm run dist:prod
git add -A && git commit -m "feat(devtools): build debugger URLs under X-Forwarded-Prefix"
```

---

### Task 5: Docs and full manual check

**Files:**
- Modify: `README.md` (remove the iOS section, iOS build flags, iOS troubleshooting and iOS links; document `server[].host`, `allowWebsocketProxy` — including that `remoteHostList` with `useProxy: true` needs it — and `X-Forwarded-Prefix`)
- Modify: `CLAUDE.md` (Android-only wording in Project Overview, Architecture, Device Abstraction and Development Workflow; add `npm test`; remove the "Tests are not configured" note)
- Modify: `config.example.yaml` (document `allowWebsocketProxy: false`)

**Interfaces:**
- Consumes: everything above.
- Produces: nothing new.

- [ ] **Step 1: Update the three documents**

- [ ] **Step 2: Full manual regression with one Android phone over USB**

Run: `npm start` and open `http://localhost:8000/`.
Expected, in order:
- The device list shows the phone under its adb-server label.
- Stream opens with the H.264 converter player; touch, typing, Back/Home, clipboard paste, rotate and screen-off all work.
- Shell opens and runs `getprop ro.product.model`.
- File listing opens `/sdcard` and downloads a file.
- Opening `http://localhost:8000/#!action=stream-qvh&udid=x` shows the device list, with no exception in the browser console.

- [ ] **Step 3: Two viewers on one device (input for step 2 of the design)**

Open the same phone's stream in two browser windows at once and tap in each.
Expected: both show live video and both can control. Record the result in the PR description; if the second viewer fails, say so — the design's fan-out fallback for `node-android` depends on it.

- [ ] **Step 4: Run all checks**

Run: `npm test && npm run lint && npm run dist:prod`
Expected: all pass.

- [ ] **Step 5: Commit and push**

```bash
git add -A && git commit -m "docs: Android-only ws-scrcpy, bind address, relay and prefix options"
git push -u fork_toantk238 feature/android-only
```
