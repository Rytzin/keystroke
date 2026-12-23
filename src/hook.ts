import { uIOhook } from 'uiohook-napi';
import { readForegroundWindow, type WindowContext } from './activeWindow';
import { startContextPolling } from './contextPolling';
import { KeyRepeatTracker, toRawKeyEvent } from './hookEvents';
import type { ProgramPathStore } from './programPaths';
import type { SessionWriter } from './sessionWriter';

export function startCapture(
  writer: SessionWriter,
  readContext: () => WindowContext = readForegroundWindow,
  pathStore?: ProgramPathStore,
): () => void {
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
  return startContextPolling(writer, readContext, pathStore);
}
