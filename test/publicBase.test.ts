import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publicBase } from '../src/server/goog-device/publicBase';

test('no header → host', () => assert.equal(publicBase('h:8000', undefined), 'h:8000'));
test('valid prefix appended', () => assert.equal(publicBase('hub', '/n/lab-linux'), 'hub/n/lab-linux'));
test('trailing slash trimmed', () => assert.equal(publicBase('hub', '/n/lab/'), 'hub/n/lab'));
test('first of repeated headers', () => assert.equal(publicBase('hub', ['/n/a', '/n/b']), 'hub/n/a'));
for (const bad of ['', '/', '//evil.example', '/n/../x', '/n/./x', 'http://x', 'n/lab', '/n/la b', '/n/lab?x=1', '/n/lab#x']) {
    test(`rejects ${JSON.stringify(bad)}`, () => assert.equal(publicBase('hub', bad), 'hub'));
}
