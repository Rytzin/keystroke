import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LruCache } from '../web/lruCache';

test('LruCache creates a value once and drops the one unused for longest', () => {
  const cache = new LruCache<string>(2);
  const created: string[] = [];
  const get = (key: string) =>
    cache.getOrCreate(key, () => {
      created.push(key);
      return key.toUpperCase();
    });

  assert.equal(get('a'), 'A');
  get('b');
  get('a');
  get('c'); // Drops b, since a was used after it.
  get('a');
  get('b');
  assert.deepEqual(created, ['a', 'b', 'c', 'b']);
});
