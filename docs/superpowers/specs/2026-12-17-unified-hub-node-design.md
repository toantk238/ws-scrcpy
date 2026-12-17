# Unified hub and nodes for Android and iOS remote control

Date: 2026-12-17
Status: draft, awaiting approval

## Intent

Two projects control devices from a browser today:

- **ws-scrcpy** (Node/TypeScript): real Android devices through adb and a
  scrcpy server on the device.
- **ios-rc** (Swift agent, React web app): iOS Simulators on a Mac.

A team wants one web page that lists every Android device and iOS Simulator
on several machines and lets people open and control any of them. Machines
that have devices run a **node**. One central **hub** fronts all nodes.

## Goals

- One launcher with three modes: `hub`, `node-android`, `node-ios`.
- One web app, served by the hub, with a single merged device list.
- `node-android` runs on macOS and Linux. `node-ios` runs on macOS.
- One Mac can run both node modes at once.
- Several people can watch and control the same device at the same time.
- Each platform keeps its own session protocol and its full feature set.
- Nodes work behind NAT: only the hub needs to be reachable.

## Non-goals

- Login, users and permissions. This is a later layer in front of the hub.
- Reserving a device for one person.
- Real iPhones. They come later inside `node-ios`, on its own development
  path, with no change to hub or web.
- A unified control protocol across platforms. The project is not used for
  automation, so nobody needs one API that drives both.
- Persistence. The hub keeps everything in memory.

## Anti-goals

- Re-implementing Android features in a common protocol only to match iOS.
- Changing how ws-scrcpy's Android client or ios-rc's agent talk to their
  devices.
- The hub knowing anything about scrcpy or about ios-rc's stream format.

## Constraints

- The iOS agent must be Swift (private Xcode 27 APIs, Apple Silicon). The
  Android side is Node. So "one project" is one repo and one launcher, not
  one binary.
- ws-scrcpy's web client is plain TypeScript built by webpack with
  `ifdef-loader`, ES5 target. ios-rc's web app is React 19 on Vite.
- ws-scrcpy has no auth and an open WebSocket relay (`action=proxy-ws`).
  ios-rc has an origin allowlist and an optional bearer token.

## Approaches considered

1. **ios-rc's protocol everywhere.** `node-android` translates scrcpy into
   ios-rc's JSON-RPC and stream format, so one web screen serves both.
   Rejected: Android's extras (clipboard, rotate, screen power, file push,
   shell, devtools, stream settings) would each need a protocol addition
   and new web UI. That is re-creation with no user for it.
2. **Hub as directory, browser connects straight to nodes.** Rejected for
   now: every node would need to be reachable from every browser with its
   own TLS certificate. Kept open as a later optimisation for video.
3. **Grow ws-scrcpy into the hub.** Rejected: its protocol is tied to
   scrcpy, and ios-rc's cleaner protocol and React app would be discarded.
4. **Chosen: thin shared layer, sessions passed through.** The hub merges
   device lists and relays bytes. Each platform's session traffic crosses
   the hub untouched, and the web app shows the platform's own screen.

## Architecture

```
Browser ── https://hub ────────────────────────────────┐
  unified web app (React)                              │
   ├─ device list      WS  /v1/rpc                     │
   ├─ iOS screen       WS  /n/<node>/v1/rpc, /v1/streams/<id>
   └─ Android screen   iframe  /n/<node>/#!action=stream&...
                                                       ▼
                                                     HUB
                             one WebSocket per node, opened by the node
                                   ▲                         ▲
                 node-android (macOS/Linux)        node-ios (macOS)
                  tunnel client + adapter           tunnel client + adapter
                  ws-scrcpy server on 127.0.0.1     iosrc agent on 127.0.0.1
                  adb, scrcpy-server                Simulators
```

### Parts

**Hub** (TypeScript, Node)

- Accepts node connections on `WS /nodes/connect`.
- Keeps the set of connected nodes and each node's device list.
- Serves the unified web app as static files.
- Serves `WS /v1/rpc`: the merged device list (see below).
- Reverse-proxies `/n/<node>/**` (HTTP and WebSocket) through that node's
  tunnel to the node's local backend. It does not inspect the bodies.

**Node** (TypeScript, Node; one package, two modes)

A node is a tunnel client plus a platform adapter plus a child process.

- Tunnel client: dials the hub, registers with a node name, reconnects
  with backoff. For each channel the hub opens, it makes the matching
  HTTP request or WebSocket to the local backend and pipes bytes.
- `node-android` adapter: starts ws-scrcpy's server on a free 127.0.0.1
  port, subscribes to its `goog-device-list` WebSocket, converts each
  device to the shared descriptor, and pushes changes to the hub.
- `node-ios` adapter: starts `iosrc --host 127.0.0.1` with a random token,
  calls `devices.watch` on its `/v1/rpc`, converts and pushes likewise.
  The tunnel client adds the token and an allowed `Origin` to requests it
  forwards, so browsers never hold the agent's token.

Platform knowledge lives in the adapters. The hub stays platform-neutral.

**Web** (React, Vite)

- Shell and device list: new, small.
- iOS screen: ios-rc's existing `Screen` component and
  `@iosrc/client`, pointed at `wss://hub/n/<node>` as the agent URL.
- Android pages: an iframe of ws-scrcpy's existing pages, loaded from
  `/n/<node>/`. The page and its server always come from the same node,
  so versions match. Each Android row in the list offers:
  - **Screen**: `#!action=stream&udid=…&player=…&ws=…`. The stream page
    needs the `ws=` parameter (`StreamClientScrcpy.ts`), so the shell
    builds it as
    `wss://hub/n/<node>/?action=proxy-adb&remote=tcp:8886&udid=…` and
    picks a default player. File push, clipboard, rotate and screen power
    are on this page already.
  - **Shell** and **Files**: `#!action=shell` and `#!action=list-files`.
    These connect through `location.pathname` and work under the prefix.
  - **Devtools**: `#!action=devtools`. Needs the ws-scrcpy fix listed
    below.
  - **Node page**: plain `/n/<node>/`, which is ws-scrcpy's own device
    list for that node. It is the escape hatch for everything the unified
    list does not surface: start or kill the scrcpy server, choose a
    player, the "configure stream" dialog.
  (My call: this gives the full Android feature set with no re-creation.)

### Tunnel

- One WebSocket per node, opened by the node.
- Framing: ws-scrcpy's existing `src/packages/multiplexer` (channel create,
  data, close over one socket), reused as a library.
- The hub opens one channel per browser request. The channel's first
  message is JSON: `{kind: "http" | "ws", method, path, query, headers}`.
  The node answers with `{status, headers}` (HTTP) or `{ok}` / `{error}`
  (WebSocket). After that the channel carries raw body bytes or WebSocket
  messages, with text and binary kept distinct.
- Closing either end closes the channel and the other end.
- Registration: the node's first message is
  `{name, mode: "android" | "ios", version}`. An optional shared secret
  (`--node-token`) can be required by the hub. A second node using a name
  already connected is refused.

### Shared device list

The hub's `/v1/rpc` follows ios-rc's JSON-RPC conventions: `hello`,
`devices.list`, `devices.watch`, and the `devices.changed` notification.

```json
{
  "id": "mac-mini/7F3A…",
  "node": "mac-mini",
  "udid": "7F3A…",
  "name": "iPhone 17",
  "platform": "ios",
  "kind": "simulator",
  "os": { "name": "iOS", "version": "27.0" },
  "state": "ready",
  "driver": "iosrc",
  "base": "/n/mac-mini"
}
```

- `id` is `<node>/<udid>` and is unique across the hub.
- `platform`: `ios` or `android`. `kind`: `simulator` or `device`.
- `driver`: `iosrc` or `scrcpy`. The web app picks the screen by this.
- `state`: `ready` or `offline` (an Android device that adb sees but that
  is unauthorised or disconnected).
- Android `name` is manufacturer plus model; `udid` is ws-scrcpy's
  `label:serial`.
- This schema is the hub's own. ios-rc's `openrpc.json` does not change.

### Shared use

No locking. Any number of browsers may open the same device.

- iOS: the agent already shares one encoder among viewers with the same
  settings and queues input per device.
- Android: the shipped scrcpy server is expected to accept several
  clients per device. This is not yet verified; check it with two browsers
  at the start of step 2. If it does not hold, `node-android` must fan one
  device connection out to several viewers, which is extra work in the
  node only. A viewer who changes stream settings changes them for all
  viewers. This is accepted.

### Failure behaviour

- Node disconnects: the hub drops its devices, sends `devices.changed`,
  and closes that node's open channels. Browsers see their session end.
- Hub restarts: nodes reconnect and re-send their device lists.
- Backend child process exits: the node restarts it and re-sends the list.
- Request for an unknown node: HTTP 502 or WebSocket close.

## Repository and launcher

A new repo holds hub, node and web. ws-scrcpy and ios-rc stay separate
repos with their own histories and are pulled in as git submodules.

```
<new repo>/
  packages/hub/        hub server
  packages/node/       tunnel client, adapters, child-process handling
  packages/shared/     device descriptor and tunnel message types
  web/                 unified React app
  vendor/ws-scrcpy/    submodule
  vendor/ios-rc/       submodule
```

Launcher:

```
rc hub          --port 8080 [--node-token T]
rc node-android --hub wss://hub:8080 --name lab-linux [--config ws-scrcpy.yaml]
rc node-ios     --hub wss://hub:8080 --name mac-mini
```

## Changes to the existing projects

**ws-scrcpy**

- Remove iOS: `src/server/appl-device`, `src/app/applDevice`, the QVH and
  MJPEG players, the `WDAP`/`QVHS`/`ATRC` channels, `INCLUDE_APPL`,
  `USE_QVH_SERVER` and `USE_WDA_MJPEG_SERVER` flags, the Appium setup
  script, and the `ios-device-lib` and `node-mjpeg-proxy` dependencies.
- Allow binding the server to 127.0.0.1 only.
- Disable `action=proxy-ws` by default (open relay).
- Make devtools URLs prefix-aware: the server builds debugger URLs at the
  root (`AdbUtils.ts`) and `WebsocketProxyOverAdb.ts` parses the
  `/proxy-adb/<udid>/…` path by position, so both miss `/n/<node>/`.
- It keeps working standalone.
- Base: a new branch off `feature/multi_servers` (the `label:serial`
  udids exist only there), pushed to the owner's fork. (My call.)

**ios-rc**

- Export `Screen` and its hooks so another app can import them.
- The repo has no remote today. The owner must create one before it can
  be a submodule. Until then the new repo can use a local path.
- The agent and ios-rc's own web app are unchanged and keep working
  standalone.

## Order of work

1. ws-scrcpy: remove iOS, add localhost binding.
2. Shared types, tunnel, hub, `node-android`. Proof: the existing ws-scrcpy
   page works through `/n/<node>/` on the hub.
3. `node-ios`. Proof: ios-rc's dev page, opened with
   `?agent=wss://hub/n/<node>`, works. The node does not serve ios-rc's
   web app, and that app is not made prefix-aware.
4. Unified web app with the merged list and both screens.

Each step ends with something that runs.

## Testing

- Tunnel: unit tests with a fake local backend, covering HTTP, WebSocket
  text and binary, close from either side, and reconnect.
- Hub: device merge and `devices.changed` on node join and leave.
- Adapters: descriptor conversion against recorded tracker messages.
- End to end by hand: one Android phone and one Simulator through a hub
  on another machine, two browsers on the same device.

## Later, without changing this design

- Login in front of the hub.
- Video straight from browser to node where the network allows it.
- Current upstream scrcpy inside `node-android`.
- Real iPhones inside `node-ios`.
- Mounting the Android client as a component in place of the iframe.

## Left to the builder

- HTTP and WebSocket libraries for hub and node.
- Tunnel backpressure and keepalive details.
- Whether the child backends are spawned or, for ws-scrcpy, imported.
- Name of the repo and the launcher.
