import { test } from 'node:test';
import assert from 'node:assert/strict';
import './stubAssets';
import { EventEmitter } from 'events';
import { ControlCenter } from '../src/server/goog-device/services/ControlCenter';

type FakeTracker = EventEmitter & { end(): void };

/** An adb client whose answers the test scripts: `trackDevices` follows `behaviour` call by call. */
function fakeAdb(behaviour: ('fail' | 'hang' | 'ok')[]) {
    const trackers: FakeTracker[] = [];
    let calls = 0;
    return {
        trackers,
        get calls() {
            return calls;
        },
        client: {
            trackDevices: () => {
                const b = behaviour[Math.min(calls++, behaviour.length - 1)];
                if (b === 'fail') return Promise.reject(new Error('cannot connect to daemon'));
                if (b === 'hang') return new Promise(() => undefined);
                const t = Object.assign(new EventEmitter(), { end: () => undefined }) as FakeTracker;
                trackers.push(t);
                return Promise.resolve(t);
            },
            listDevices: () => Promise.resolve([{ id: 'abc', type: 'device' }]),
        },
    };
}

let n = 0;
/** A ControlCenter on the fake client, recording which serials it learned about, with short waits. */
function center(adb: ReturnType<typeof fakeAdb>) {
    const cc = ControlCenter.register({ label: `t${n++}`, host: '127.0.0.1', port: 1 });
    const seen: string[] = [];
    const states = new Map<string, string>();
    Object.assign(cc as unknown as Record<string, unknown>, {
        client: adb.client,
        waitAfterError: 10,
        callTimeoutMs: 100,
        handleConnected: (id: string, state: string) => {
            seen.push(id);
            states.set(id, state);
        },
    });
    return { cc, seen, states };
}

async function until(check: () => boolean, ms = 3000): Promise<void> {
    const end = Date.now() + ms;
    while (!check()) {
        if (Date.now() > end) throw new Error('timed out');
        await new Promise((r) => setTimeout(r, 10));
    }
}

test('adb not answering at startup: keeps trying, then discovers devices', async () => {
    const adb = fakeAdb(['fail', 'fail', 'ok']);
    const { cc, seen } = center(adb);
    try {
        await cc.start();
        await until(() => seen.includes('abc'));
        assert.equal(adb.calls, 3);
    } finally {
        cc.release();
    }
});

test('adb lost a second time later: discovers devices again each time', async () => {
    const adb = fakeAdb(['ok', 'fail', 'ok', 'fail', 'ok']);
    const { cc, seen } = center(adb);
    try {
        await cc.start();
        await until(() => seen.length === 1);
        adb.trackers[0].emit('error', new Error('adb went away'));
        await until(() => seen.length === 2);
        adb.trackers[1].emit('end');
        await until(() => seen.length === 3);
        assert.equal(adb.calls, 5);
    } finally {
        cc.release();
    }
});

test('adb accepting but never answering: gives up on that call and tries again', async () => {
    const adb = fakeAdb(['hang', 'ok']);
    const { cc, seen } = center(adb);
    try {
        void cc.start();
        await until(() => seen.includes('abc'));
    } finally {
        cc.release();
    }
});

test('release stops retrying', async () => {
    const adb = fakeAdb(['fail']);
    const { cc } = center(adb);
    await cc.start();
    cc.release();
    const after = adb.calls;
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(adb.calls, after);
});

test('a phone unplugged while adb was away is marked gone when discovery resumes', async () => {
    const adb = fakeAdb(['ok']);
    const { cc, states } = center(adb);
    const label = (cc as unknown as { adbServer: { label: string } }).adbServer.label;
    (cc as unknown as { deviceMap: Map<string, { udid: string }> }).deviceMap.set(`${label}:gone`, { udid: 'gone' });
    try {
        await cc.start();
        assert.equal(states.get('abc'), 'device');
        assert.equal(states.get('gone'), 'disconnected');
    } finally {
        cc.release();
    }
});
