import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KeyRepeatTracker, toRawKeyEvent } from '../src/hookEvents';

test('KeyRepeatTracker flags a second keydown for the same key as a repeat', () => {
  const tracker = new KeyRepeatTracker();
  assert.equal(tracker.onKeyDown(0x001e), false);
  assert.equal(tracker.onKeyDown(0x001e), true);
  assert.equal(tracker.onKeyDown(0x001e), true);
});

test('KeyRepeatTracker clears repeat state after a keyup', () => {
  const tracker = new KeyRepeatTracker();
  tracker.onKeyDown(0x001e);
  tracker.onKeyUp(0x001e);
  assert.equal(tracker.onKeyDown(0x001e), false);
});

test('KeyRepeatTracker tracks each keycode independently', () => {
  const tracker = new KeyRepeatTracker();
  assert.equal(tracker.onKeyDown(0x001e), false); // A
  assert.equal(tracker.onKeyDown(0x0030), false); // B, different key
  assert.equal(tracker.onKeyDown(0x001e), true); // A again, repeat
});

test('toRawKeyEvent maps a uiohook-shaped event and modifier state', () => {
  const raw = toRawKeyEvent(
    { keycode: 0x0e1d, shiftKey: true, ctrlKey: true, altKey: false, metaKey: false },
    'down',
    false,
  );
  assert.deepEqual(raw, {
    eventType: 'down',
    isRepeat: false,
    shift: true,
    ctrl: true,
    alt: false,
    meta: false,
    keycode: 0x0e1d,
  });
});
