# Hub and node-android: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A new repo whose `rc hub` and `rc node-android` modes put every Android phone on several machines behind one hub, with ws-scrcpy's own pages working unchanged at `http://<hub>/n/<node>/`.

**Architecture:** Step 2 of four in the design. A node dials the hub over one WebSocket (the tunnel) and registers. The hub merges node device lists, serves them on `WS /v1/rpc`, and forwards every HTTP request and WebSocket under `/n/<node>/` through that node's tunnel, prefix stripped, to ws-scrcpy running on the node's `127.0.0.1`. The hub never reads the forwarded bytes.

**Tech Stack:** Node 24 running TypeScript directly (type stripping, no build step), pnpm workspace, `ws` 8, `yaml` 2, `node:test`, `tsc --noEmit` for type checks.

**Spec:** `docs/superpowers/specs/2026-12-17-unified-hub-node-design.md` (in the ws-scrcpy repo). This plan lives beside it because the new repo does not exist yet.

## Global Constraints

- New repo at `/Volumes/Extreme/Workspace/device-hub`, launcher command `rc`. (Name is the builder's call in the spec; this is that call.)
- Layout from the spec: `packages/hub`, `packages/node`, `packages/shared`, plus `packages/cli` for the launcher; `vendor/ws-scrcpy` as a git submodule. `web/` and `vendor/ios-rc` arrive in later steps.
- The submodule points at the local ws-scrcpy repo (`/Volumes/Extreme/Workspace/ws-scrcpy`, branch `feature/multi_servers`, commit `0c65d0e` or later) until that branch is pushed to the fork; switching the URL later is one `git submodule set-url`.
- TypeScript must be erasable syntax only (no `enum`, no parameter properties, no `namespace`), imports use explicit `.ts` extensions, `import type` for types. tsconfig: `"erasableSyntaxOnly": true, "verbatimModuleSyntax": true, "allowImportingTsExtensions": true, "noEmit": true, "module": "nodenext", "strict": true`.
- Runtime dependencies: `ws` and `yaml` only. No HTTP framework: `node:http`.
- No login, no reservations (spec non-goals). Optional shared node secret `--node-token` only.
- Shared device descriptor exactly as the spec's "Shared device list" section: `id`, `node`, `udid`, `name`, `platform`, `kind`, `os {name, version}`, `state` (`ready` | `offline`), `driver`, `base`.
- The hub forwards the browser's `Host` header unchanged to the backend and adds `X-Forwarded-Prefix: /n/<node>` (ws-scrcpy builds devtools links from these).
- Root scripts: `pnpm test` (all tests), `pnpm typecheck`, `pnpm rc <mode> …`.

## Review Focus

1. **A browser tab closes mid-stream, or the node's backend drops the socket:** the other side closes too, and the hub and node forget the channel. Tests in Task 5.
2. **A node's network blips while people are watching:** the hub drops that node's devices and closes its open sessions; when the node reconnects, its devices come back and new sessions work. Tests in Task 6.
3. **Video-sized binary messages (hundreds of KB) and several sessions at once over one tunnel:** bytes arrive intact and in order per channel. Test in Task 5.
4. **`/n/<node>` without a trailing slash:** ws-scrcpy's page uses relative asset paths, so the hub must redirect to `/n/<node>/`. Test in Task 4.
5. **Node names that would break routing** (`a/b`, spaces, empty, longer than 64): refused at registration with a clear close reason. Test in Task 6.

---

### Task 1: Repo scaffold and the shared tunnel codec

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `tsconfig.json`, `.gitignore`, `.nvmrc` (`24`)
- Create: `packages/shared/package.json` (name `@rc/shared`, `"type": "module"`, `"exports": "./src/index.ts"`)
- Create: `packages/shared/src/index.ts`, `packages/shared/src/frame.ts`, `packages/shared/src/types.ts`
- Test: `packages/shared/test/frame.test.ts`
- Submodule: `vendor/ws-scrcpy`

**Interfaces:**
- Produces, in `@rc/shared`:
  - `const FrameType = { Open: 1, Opened: 2, Binary: 3, Text: 4, End: 5, Close: 6 } as const` and `type FrameType`.
  - `encodeFrame(type: FrameType, channel: number, payload?: Uint8Array | string): Buffer` — wire format `[u8 type][u32 BE channel][payload]`; a string payload is UTF-8.
  - `decodeFrame(buf: Buffer): { type: FrameType; channel: number; payload: Buffer }` — throws `Error('bad frame')` when shorter than 5 bytes or the type is unknown.
  - `encodeJsonFrame(type, channel, value: unknown): Buffer` and `decodeJson<T>(payload: Buffer): T`.
  - Types in `types.ts`:
    - `OpenRequest = { kind: 'http' | 'ws'; method: string; path: string; headers: Record<string, string | string[]> }` (`path` includes the query string, prefix already stripped)
    - `OpenedReply = { status?: number; headers?: Record<string, string | string[]> }`
    - `CloseInfo = { code?: number; reason?: string; error?: string }`
    - `NodeMode = 'android' | 'ios'`
    - `NodeHello = { type: 'hello'; name: string; mode: NodeMode; version: string; token?: string }`
    - `NodeDevice = { udid: string; name: string; platform: 'android' | 'ios'; kind: 'device' | 'simulator'; os: { name: string; version: string }; state: 'ready' | 'offline'; driver: 'scrcpy' | 'iosrc' }`
    - `NodeDevices = { type: 'devices'; devices: NodeDevice[] }`
    - `SharedDevice = NodeDevice & { id: string; node: string; base: string }`

- [ ] **Step 1: Create the repo, workspace files and submodule**

```bash
mkdir -p /Volumes/Extreme/Workspace/device-hub && cd /Volumes/Extreme/Workspace/device-hub && git init -b main
git -c protocol.file.allow=always submodule add -b feature/multi_servers /Volumes/Extreme/Workspace/ws-scrcpy vendor/ws-scrcpy
pnpm add -w -D typescript @types/node @types/ws
```

Root `package.json` scripts: `"test": "node --test \"packages/*/test/**/*.test.ts\""`, `"typecheck": "tsc -p ."`, `"rc": "node packages/cli/src/rc.ts"`. `.gitignore`: `node_modules/`, `.rc/`.

- [ ] **Step 2: Write the failing codec tests**

```ts
test('round-trips binary payload', () => {
    const f = decodeFrame(encodeFrame(FrameType.Binary, 7, new Uint8Array([1, 2, 3])));
    assert.deepEqual([f.type, f.channel, [...f.payload]], [FrameType.Binary, 7, [1, 2, 3]]);
});
test('round-trips text payload as utf-8', () => {
    assert.equal(decodeFrame(encodeFrame(FrameType.Text, 1, 'héllo')).payload.toString('utf8'), 'héllo');
});
test('channel uses all 32 bits', () => {
    assert.equal(decodeFrame(encodeFrame(FrameType.End, 0xffffffff)).channel, 0xffffffff);
});
test('empty payload', () => assert.equal(decodeFrame(encodeFrame(FrameType.End, 3)).payload.length, 0));
test('json frame', () => {
    const f = decodeFrame(encodeJsonFrame(FrameType.Close, 2, { code: 1000 }));
    assert.deepEqual(decodeJson(f.payload), { code: 1000 });
});
test('rejects short buffer', () => assert.throws(() => decodeFrame(Buffer.from([1, 0])), /bad frame/));
test('rejects unknown type', () => assert.throws(() => decodeFrame(Buffer.from([99, 0, 0, 0, 1])), /bad frame/));
```

Import from `'@rc/shared'` (not a relative path), so the test also proves workspace packages load under Node's type stripping.

- [ ] **Step 3: Run and see them fail**

Run: `pnpm test`
Expected: FAIL — `@rc/shared` has no `encodeFrame`.

- [ ] **Step 4: Implement `frame.ts`, `types.ts`, `index.ts`**

- [ ] **Step 5: Run tests and type check**

Run: `pnpm test && pnpm typecheck`
Expected: 7 passing; no type errors.

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "chore: scaffold device-hub workspace with tunnel frame codec"
```

---

### Task 2: Hub node registry

**Files:**
- Create: `packages/hub/package.json` (`@rc/hub`, depends on `@rc/shared`, `ws`), `packages/hub/src/registry.ts`
- Test: `packages/hub/test/registry.test.ts`

**Interfaces:**
- Consumes: `NodeDevice`, `SharedDevice`, `NodeMode` from Task 1.
- Produces: `class Registry extends EventEmitter` with
  - `static validName(name: string): boolean` — `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`
  - `add(name: string, mode: NodeMode): void` — throws `Error('duplicate node')` if present
  - `remove(name: string): void`
  - `has(name: string): boolean`
  - `setDevices(name: string, devices: NodeDevice[]): void` — ignored for unknown names
  - `devices(): SharedDevice[]` — sorted by `id`
  - event `'changed'` (no args) after any `add`, `remove` or `setDevices`

- [ ] **Step 1: Write the failing tests**

```ts
const dev = (udid: string): NodeDevice => ({ udid, name: 'Pixel', platform: 'android', kind: 'device',
    os: { name: 'Android', version: '15' }, state: 'ready', driver: 'scrcpy' });
test('merges devices with node-scoped ids and base', () => {
    const r = new Registry(); r.add('lab', 'android'); r.setDevices('lab', [dev('local:abc')]);
    assert.deepEqual(r.devices()[0], { ...dev('local:abc'), id: 'lab/local:abc', node: 'lab', base: '/n/lab' });
});
test('same udid on two nodes stays distinct', () => {
    const r = new Registry(); r.add('a', 'android'); r.add('b', 'android');
    r.setDevices('a', [dev('x')]); r.setDevices('b', [dev('x')]);
    assert.deepEqual(r.devices().map((d) => d.id), ['a/x', 'b/x']);
});
test('remove drops the node devices', () => {
    const r = new Registry(); r.add('a', 'android'); r.setDevices('a', [dev('x')]); r.remove('a');
    assert.equal(r.devices().length, 0);
});
test('duplicate add throws', () => {
    const r = new Registry(); r.add('a', 'android'); assert.throws(() => r.add('a', 'ios'), /duplicate node/);
});
test('emits changed', () => {
    const r = new Registry(); let n = 0; r.on('changed', () => n++);
    r.add('a', 'android'); r.setDevices('a', []); r.remove('a'); assert.equal(n, 3);
});
for (const bad of ['', 'a/b', 'a b', '-a', 'x'.repeat(65), '../x']) {
    test(`rejects name ${JSON.stringify(bad)}`, () => assert.equal(Registry.validName(bad), false));
}
test('accepts lab-linux.01', () => assert.equal(Registry.validName('lab-linux.01'), true));
```

- [ ] **Step 2: Run and see them fail** — Run: `pnpm test` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement `Registry`**
- [ ] **Step 4: Run** — Run: `pnpm test && pnpm typecheck` — Expected: all passing.
- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat(hub): node registry with merged device list"`

---

### Task 3: Hub device list over JSON-RPC

**Files:**
- Create: `packages/hub/src/rpc.ts`, `packages/hub/src/server.ts`
- Test: `packages/hub/test/rpc.test.ts`, `packages/hub/test/helpers.ts`

**Interfaces:**
- Consumes: `Registry` from Task 2.
- Produces:
  - `startHub(opts: { port: number; host?: string; nodeToken?: string }): Promise<Hub>` in `server.ts`, where `Hub = { port: number; registry: Registry; close(): Promise<void> }`. `port: 0` picks a free port; `Hub.port` reports it. Later tasks add routes to this same server.
  - `WS /v1/rpc`, JSON-RPC 2.0, ios-rc conventions:
    - `hello {client, protocol: "1"}` → `{protocol: "1", hub: {version}, scopes: ["view", "control"]}`
    - `devices.list` → `{devices: SharedDevice[]}`
    - `devices.watch` → `{}`; afterwards the notification `devices.changed {devices}` after every registry `'changed'`
    - any method before `hello` → error `{code: 1000, message: "not_ready"}`; unknown method → `{code: -32601, message: "method not found"}`; unparsable message → `{code: -32700}` with `id: null`
  - Test helper `rpcClient(url): Promise<{ call(method, params?): Promise<any>; notifications: any[]; close(): void }>`.

- [ ] **Step 1: Write the failing tests**

```ts
test('call before hello is not_ready', async () => { /* devices.list → error.code === 1000 */ });
test('hello then devices.list returns registry devices', async () => {
    // hub.registry.add('lab','android'); setDevices('lab',[dev('x')]) → result.devices[0].id === 'lab/x'
});
test('devices.watch pushes devices.changed', async () => {
    // after watch, registry.add('n2','android') → a notification with method 'devices.changed' arrives within 1 s
});
test('unknown method', async () => { /* error.code === -32601 */ });
test('garbage message', async () => { /* raw 'not json' → error.code === -32700, id null */ });
```

Each test starts its own hub with `port: 0` and closes it.

- [ ] **Step 2: Run and see them fail** — Expected: FAIL, `startHub` not found.
- [ ] **Step 3: Implement `startHub` (an `http.Server` plus `WebSocketServer({ noServer: true })` dispatching on `upgrade` by path) and `rpc.ts`**
- [ ] **Step 4: Run** — `pnpm test && pnpm typecheck` — Expected: all passing.
- [ ] **Step 5: Commit** — `git commit -am "feat(hub): device list over JSON-RPC"` (add new files first)

---

### Task 4: Tunnel — registration and HTTP forwarding

**Files:**
- Create: `packages/hub/src/tunnel.ts` (hub side: `/nodes/connect`, channel table, `/n/<node>/**` HTTP)
- Create: `packages/node/package.json` (`@rc/node`, depends on `@rc/shared`, `ws`, `yaml`), `packages/node/src/tunnelClient.ts`
- Test: `packages/hub/test/tunnel-http.test.ts`, `packages/hub/test/fakeBackend.ts`

**Interfaces:**
- Consumes: `encodeFrame`, `decodeFrame`, `OpenRequest`, `OpenedReply`, `NodeHello`, `NodeDevices` (Task 1); `Registry` (Task 2); `startHub` (Task 3).
- Produces:
  - Hub: `WS /nodes/connect`. First text message must be `NodeHello` within 5 s. Rejections close the socket: `4001 "bad hello"`, `4003 "bad token"`, `4009 "duplicate node"`, `4010 "bad name"`. Accepted → hub replies text `{"type":"welcome"}` and calls `registry.add`. Text `NodeDevices` → `registry.setDevices`. Socket close → `registry.remove` and close every channel of that node.
  - Hub HTTP: `/n/<name>` → `301` to `/n/<name>/` (query kept). `/n/<name>/<rest>` → channel `Open {kind:'http', method, path: '/<rest>?<query>', headers}` with the browser's headers minus hop-by-hop ones (`connection`, `keep-alive`, `transfer-encoding`, `upgrade`, `proxy-*`, `te`, `trailer`) and plus `x-forwarded-prefix: /n/<name>`; `Host` unchanged. Request body → `Binary` frames then `End`. Node replies `Opened {status, headers}`, `Binary` frames, `End`. Unknown node → `502` text `unknown node`. Node gone mid-response → response destroyed.
  - Node: `class TunnelClient extends EventEmitter` with `constructor(opts: { hub: string; name: string; mode: NodeMode; token?: string; backend: string; version: string })` (`backend` like `http://127.0.0.1:8123`), `start(): void`, `stop(): Promise<void>`, `sendDevices(devices: NodeDevice[]): void` (remembered and re-sent after each reconnect), events `'connected'`, `'disconnected'`, `'rejected' (code: number, reason: string)`. HTTP channels are served with `http.request` to `backend` and piped back.
  - Test helper `fakeBackend(): Promise<{ url: string; seen: { path: string; headers: http.IncomingHttpHeaders }[]; close() }>` — HTTP: `GET /hello?x=1` → `200 text/plain "hi"`; `POST /echo` → echoes the body; WebSocket at `/ws` echoes text and binary (used in Task 5).

- [ ] **Step 1: Write the failing tests**

```ts
test('GET through the hub reaches the backend with prefix stripped', async () => {
    // hub + backend + TunnelClient(name 'lab'); await 'connected'
    // fetch(`http://127.0.0.1:${hub.port}/n/lab/hello?x=1`) → status 200, body 'hi'
    // backend.seen[0].path === '/hello?x=1'; headers['x-forwarded-prefix'] === '/n/lab'
    // headers.host === `127.0.0.1:${hub.port}`
});
test('POST body round-trips', async () => { /* 300 kB random body to /n/lab/echo comes back byte-equal */ });
test('missing trailing slash redirects', async () => {
    // fetch(`/n/lab?a=1`, { redirect: 'manual' }) → 301, location '/n/lab/?a=1'
});
test('unknown node is 502', async () => { /* fetch('/n/nope/') → 502 */ });
test('registration adds the node; devices reach the registry', async () => {
    // client.sendDevices([dev('x')]) → hub.registry.devices()[0].id === 'lab/x' within 1 s
});
```

- [ ] **Step 2: Run and see them fail** — Expected: FAIL, `/nodes/connect` refused / `TunnelClient` not found.
- [ ] **Step 3: Implement hub `tunnel.ts` and node `TunnelClient` (HTTP channels only)**
- [ ] **Step 4: Run** — `pnpm test && pnpm typecheck` — Expected: all passing.
- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat: node tunnel with registration and HTTP forwarding"`

---

### Task 5: Tunnel — WebSocket forwarding

**Files:**
- Modify: `packages/hub/src/tunnel.ts`, `packages/node/src/tunnelClient.ts`
- Test: `packages/hub/test/tunnel-ws.test.ts`

**Interfaces:**
- Consumes: everything from Task 4.
- Produces:
  - Hub: WebSocket upgrade on `/n/<name>/<rest>` → `Open {kind:'ws', …}` (same header rules). The hub completes the browser's upgrade only after `Opened`; a `Close` before `Opened` answers the upgrade with `502`. Browser text messages → `Text` frames, binary → `Binary`; browser close → `Close {code, reason}` (codes 1005/1006 sent as 1000). Node `Text`/`Binary` → browser text/binary messages; node `Close` → browser close with that code and reason (invalid close codes mapped to 1011).
  - Node: for `kind:'ws'`, opens `new WebSocket(backendWs + path, { headers })` keeping `Host` and `x-forwarded-prefix`; replies `Opened {}` on open, `Close {error}` on failure; then pipes as above.

- [ ] **Step 1: Write the failing tests**

```ts
test('text and binary echo through the tunnel', async () => { /* ws to /n/lab/ws: 'ping' → 'ping'; Buffer [1,2,3] → [1,2,3] as binary */ });
test('large binary messages arrive intact and in order', async () => {
    // send 20 messages of 400 kB, each filled with its index; all 20 come back in order and byte-equal
});
test('two sessions on one tunnel stay separate', async () => { /* two ws clients, interleaved sends, each gets only its own echoes */ });
test('browser close reaches the backend', async () => { /* client.close(4000,'bye') → backend sees close code 4000 within 1 s; hub channel count back to 0 */ });
test('backend close reaches the browser', async () => { /* backend closes with 4005 'gone' → client close event code 4005 reason 'gone' */ });
test('backend refusing the upgrade gives the browser an error', async () => { /* ws to /n/lab/nows (backend 404s it) → client 'unexpected-response' or 'error' */ });
```

Expose a test-only read of open channels as `hub.channelCount(): number` on the `Hub` object.

- [ ] **Step 2: Run and see them fail** — Expected: FAIL.
- [ ] **Step 3: Implement WebSocket channels on both sides**
- [ ] **Step 4: Run** — `pnpm test && pnpm typecheck` — Expected: all passing.
- [ ] **Step 5: Commit** — `git commit -am "feat: WebSocket forwarding over the tunnel"`

---

### Task 6: Tunnel lifecycle

**Files:**
- Modify: `packages/hub/src/tunnel.ts`, `packages/node/src/tunnelClient.ts`
- Test: `packages/hub/test/tunnel-lifecycle.test.ts`

**Interfaces:**
- Consumes: Tasks 4–5.
- Produces: `TunnelClient` reconnects after any disconnect except rejections 4003, 4009 and 4010, with backoff 0.5 s doubling to a 10 s cap, reset after a successful `welcome`; backoff base overridable through an optional `opts.backoffMs` for tests. Hub pings each node every 15 s and drops a node that misses two pongs.

- [ ] **Step 1: Write the failing tests**

```ts
test('node token required when hub sets one', async () => { /* hub nodeToken 's'; client token 'x' → 'rejected' 4003; token 's' → 'connected' */ });
test('duplicate name refused', async () => { /* second client 'lab' → 'rejected' 4009; first still connected */ });
test('bad name refused', async () => { /* name 'a/b' → 'rejected' 4010 */ });
test('node disconnect drops devices and closes sessions', async () => {
    // open browser ws via /n/lab/ws; kill the node's tunnel socket → registry empty and browser ws closed within 1 s
});
test('node reconnects and re-sends devices', async () => {
    // backoffMs 50; close the hub-side socket of the node → 'connected' fires again; registry has the devices again
});
test('hub restart: node comes back', async () => {
    // close hub, start a new hub on the same port → client reconnects; registry has the node
});
```

- [ ] **Step 2: Run and see them fail** — Expected: FAIL.
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** — `pnpm test && pnpm typecheck` — Expected: all passing.
- [ ] **Step 5: Commit** — `git commit -am "feat: tunnel auth, name checks, reconnect and liveness"`

---

### Task 7: Android adapter

**Files:**
- Create: `packages/node/src/android/descriptor.ts`, `packages/node/src/android/tracker.ts`
- Test: `packages/node/test/android-descriptor.test.ts`, `packages/node/test/fixtures/goog-devicelist.json`

**Interfaces:**
- Consumes: `NodeDevice` (Task 1).
- Produces:
  - `toNodeDevice(d: GoogDescriptor): NodeDevice` where `GoogDescriptor` is the subset of ws-scrcpy's `GoogDeviceDescriptor` used: `udid`, `state`, `'ro.product.manufacturer'`, `'ro.product.model'`, `'ro.build.version.release'`. Mapping: `udid` as is; `name` = `"<manufacturer> <model>"` (either part may be empty: trim; both empty → `udid`); `platform 'android'`; `kind 'device'`; `os {name: 'Android', version: release || ''}`; `state` `'ready'` when ws-scrcpy's state is `'device'`, else `'offline'`; `driver 'scrcpy'`.
  - `class AndroidTracker extends EventEmitter` — `constructor(wsUrl: string)` (e.g. `ws://127.0.0.1:8123/?action=goog-device-list`), `start()`, `stop()`, event `'devices' (devices: NodeDevice[])`. Keeps a map by udid: `devicelist` replaces it, `deviceevent` upserts one; emits the full list after each message. Reconnects every 1 s while started.

- [ ] **Step 1: Record a fixture**

With ws-scrcpy running locally (see Task 8 Step 6 for the command), save one `devicelist` message from `?action=goog-device-list` to `fixtures/goog-devicelist.json`.

- [ ] **Step 2: Write the failing tests**

```ts
test('maps a ready phone', () => {
    const d = toNodeDevice({ udid: 'local:0f556a39', state: 'device', 'ro.product.manufacturer': 'samsung',
        'ro.product.model': 'SM-G885F', 'ro.build.version.release': '10' });
    assert.deepEqual(d, { udid: 'local:0f556a39', name: 'samsung SM-G885F', platform: 'android', kind: 'device',
        os: { name: 'Android', version: '10' }, state: 'ready', driver: 'scrcpy' });
});
test('unauthorized phone is offline', () => assert.equal(toNodeDevice({ udid: 'u', state: 'unauthorized' } as any).state, 'offline'));
test('no model falls back to udid', () => assert.equal(toNodeDevice({ udid: 'u', state: 'device' } as any).name, 'u'));
test('fixture maps every device', () => { /* every entry of the recorded list maps, ids unique */ });
test('tracker merges devicelist and deviceevent', async () => {
    // fake ws server sends devicelist [a,b] then deviceevent b(state offline) → last 'devices' has a ready, b offline
});
```

- [ ] **Step 3: Run and see them fail** — Expected: FAIL.
- [ ] **Step 4: Implement**
- [ ] **Step 5: Run** — `pnpm test && pnpm typecheck` — Expected: all passing.
- [ ] **Step 6: Commit** — `git add -A && git commit -m "feat(node): Android device adapter for ws-scrcpy"`

---

### Task 8: `rc` launcher, node-android mode, hub index page, end-to-end proof

**Files:**
- Create: `packages/node/src/android/wsScrcpy.ts`, `packages/node/src/android/mode.ts`
- Create: `packages/cli/package.json` (`@rc/cli`), `packages/cli/src/rc.ts`
- Modify: `packages/hub/src/server.ts` (`GET /` index page)
- Create: `README.md`
- Test: `packages/node/test/wsScrcpy-config.test.ts`, `packages/hub/test/index-page.test.ts`

**Interfaces:**
- Consumes: `startHub` (Task 3), `TunnelClient` (Tasks 4–6), `AndroidTracker` (Task 7).
- Produces:
  - `buildWsScrcpyConfig(user: Record<string, unknown> | undefined, port: number): Record<string, unknown>` — the user's ws-scrcpy config with `server` replaced by `[{ secure: false, port, host: '127.0.0.1' }]` and `allowWebsocketProxy` forced to `false`; everything else (notably `adbServers`) kept.
  - `runNodeAndroid(opts: { hub: string; name: string; token?: string; config?: string; wsScrcpy: string }): Promise<void>` — reads `opts.config` (YAML or JSON), picks a free port, writes the merged config as JSON to `.rc/<name>-ws-scrcpy.json`, spawns `node <wsScrcpy>/index.js` with `WS_SCRCPY_CONFIG` set and stdio inherited with a `[ws-scrcpy]` prefix, waits until `goog-device-list` accepts a connection (30 s timeout → exit 1 with a message), then starts `AndroidTracker` and `TunnelClient` (`mode 'android'`, `backend http://127.0.0.1:<port>`). If the child exits, restart it after 1 s. SIGINT/SIGTERM stop everything.
  - `rc hub --port 8080 [--host 0.0.0.0] [--node-token T]`
  - `rc node-android --hub ws://hub:8080 --name lab-linux [--token T] [--config ws-scrcpy.yaml] [--ws-scrcpy vendor/ws-scrcpy/dist]`; `--hub` and `--name` required; usage text and exit code 2 on bad arguments.
  - Hub `GET /` → `200 text/html`: one row per node (name, mode, device count) with a link to `/n/<name>/`; `GET /` with no nodes says "No nodes connected". Node names are HTML-escaped.

- [ ] **Step 1: Write the failing tests**

```ts
test('server forced to localhost, adbServers kept', () => {
    const c = buildWsScrcpyConfig({ server: [{ port: 80 }], adbServers: [{ label: 'local' }], allowWebsocketProxy: true }, 9001);
    assert.deepEqual(c, { server: [{ secure: false, port: 9001, host: '127.0.0.1' }], adbServers: [{ label: 'local' }], allowWebsocketProxy: false });
});
test('no user config', () => assert.deepEqual(buildWsScrcpyConfig(undefined, 9001).server, [{ secure: false, port: 9001, host: '127.0.0.1' }]));
test('index page lists nodes with links', async () => { /* registry.add('lab','android') → GET / contains href="/n/lab/" */ });
test('index page escapes names', async () => { /* direct registry.add('a<b','android') bypassing validName → body contains 'a&lt;b' */ });
```

- [ ] **Step 2: Run and see them fail** — Expected: FAIL.
- [ ] **Step 3: Implement `wsScrcpy.ts`, `mode.ts`, `rc.ts`, the index page**
- [ ] **Step 4: Run** — `pnpm test && pnpm typecheck` — Expected: all passing.
- [ ] **Step 5: Build ws-scrcpy in the submodule**

Run: `cd vendor/ws-scrcpy && npm ci && npm run dist:prod`
Expected: `dist/index.js` exists.

- [ ] **Step 6: End-to-end proof on this Mac with the attached phones**

In three terminals (or background processes):
```bash
pnpm rc hub --port 8080
pnpm rc node-android --hub ws://127.0.0.1:8080 --name mac-mini --config /Volumes/Extreme/Workspace/ws-scrcpy/config.yaml
```
Expected, checked with a script rather than by hand:
- `GET http://127.0.0.1:8080/` lists `mac-mini` with a link to `/n/mac-mini/`.
- A `/v1/rpc` client gets `devices.list` with every attached phone as `mac-mini/local:<serial>`, `driver: 'scrcpy'`, `state: 'ready'`.
- `GET /n/mac-mini/` returns ws-scrcpy's `index.html`; `GET /n/mac-mini/bundle.js` returns 200.
- A WebSocket to `/n/mac-mini/?action=goog-device-list` receives a `devicelist`.
- A WebSocket to `/n/mac-mini/?action=proxy-adb&remote=tcp%3A8886&udid=local%3A<serial>` receives `scrcpy_initial`, and after sending video settings (as in the step-1 probe), H.264 data.
- Stopping the node process removes `mac-mini` from the device list within 1 s; restarting it brings the phones back.

Then open `http://127.0.0.1:8080/n/mac-mini/` in a browser and leave the visual check of the device list and one stream to the user (no input is sent to the shared phones).

- [ ] **Step 7: README and commit**

`README.md`: what the repo is, link to the design, requirements (Node 24, pnpm, adb), setup (`git submodule update --init`, `pnpm install`, building ws-scrcpy), the two commands, and that there is no login yet.

```bash
git add -A && git commit -m "feat: rc launcher with hub and node-android modes"
```
