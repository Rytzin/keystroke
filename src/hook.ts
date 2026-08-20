import { uIOhook } from 'uiohook-napi';
import type { SessionWriter } from './sessionWriter';
import { KeyRepeatTracker, toRawKeyEvent } from './hookEvents';

export function startCapture(writer: SessionWriter): void {
  const tracker = new KeyRepeatTracker();

  uIOhook.on('keydown', (e) => {
    const isRepeat = tracker.onKeyDown(e.keycode);
    writer.recordEvent(toRawKeyEvent(e, 'down', isRepeat));
  });

  uIOhook.on('keyup', (e) => {
    tracker.onKeyUp(e.keycode);
    writer.recordEvent(toRawKeyEvent(e, 'up', false));
  });

  uIOhook.start();
}
