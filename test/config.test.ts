import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Config } from '../src/server/Config';
import { full } from './helpers';

test('parseServerItem keeps host', () => {
    assert.equal(Config.parseServerItem({ port: 8000, host: '127.0.0.1' }).host, '127.0.0.1');
});

test('parseServerItem leaves host unset by default', () => {
    assert.equal('host' in Config.parseServerItem({ port: 8000 }), false);
});

test('getHostList drops ios entries', () => {
    const c = new Config(
        full({
            remoteHostList: [
                { type: 'ios', secure: false, hostname: 'a', port: 1 },
                { type: ['android', 'ios'], secure: false, hostname: 'b', port: 2 },
            ],
        } as any),
    );
    assert.deepEqual(
        c.getHostList().map((h) => [h.hostname, h.type]),
        [['b', 'android']],
    );
});

test('legacy runApplTracker key is accepted', () => {
    assert.doesNotThrow(() => new Config(full({ runApplTracker: true } as any)));
});

test('relay off by default', () => {
    assert.equal(new Config(full({})).allowWebsocketProxy, false);
});

test('relay on when configured', () => {
    assert.equal(new Config(full({ allowWebsocketProxy: true } as any)).allowWebsocketProxy, true);
});

test('startupWarnings flags useProxy hosts when relay is off', () => {
    const c = new Config(
        full({ remoteHostList: [{ type: 'android', secure: false, hostname: 'b', port: 2, useProxy: true }] }),
    );
    assert.equal(c.startupWarnings().length, 1);
    assert.match(c.startupWarnings()[0], /allowWebsocketProxy/);
});

test('startupWarnings empty when relay is on', () => {
    const c = new Config(
        full({
            allowWebsocketProxy: true,
            remoteHostList: [{ type: 'android', secure: false, hostname: 'b', port: 2, useProxy: true }],
        }),
    );
    assert.deepEqual(c.startupWarnings(), []);
});
