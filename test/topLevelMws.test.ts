import { test } from 'node:test';
import assert from 'node:assert/strict';
import { topLevelMws } from '../src/server/mw/topLevelMws';
import { WebsocketProxy } from '../src/server/mw/WebsocketProxy';
import { WebsocketMultiplexer } from '../src/server/mw/WebsocketMultiplexer';

test('relay excluded when off', () => {
    const list = topLevelMws(false);
    assert.equal(list.includes(WebsocketProxy), false);
    assert.equal(list.includes(WebsocketMultiplexer), true);
});

test('relay included when on', () => {
    assert.equal(topLevelMws(true).includes(WebsocketProxy), true);
});
