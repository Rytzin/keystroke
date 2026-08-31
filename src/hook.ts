import { uIOhook } from 'uiohook-napi';
import type { SessionWriter } from './sessionWriter';
import { KeyRepeatTracker, toRawKeyEvent } from './hookEvents';
import { readForegroundWindow, type WindowContext } from './activeWindow';
import type { ProgramPathStore } from './programPaths';

export const CONTEXT_POLL_INTERVAL_MS = 3000;

function contextsEqual(a: WindowContext, b: WindowContext): boolean {
  return a.process === b.process && a.title === b.title;
}

// Runs on its own timer, entirely off the keydown/keyup hot path below, so
// polling the foreground window can never add latency to keystroke capture.
// Exported (and given an injectable readContext) so it can be tested without
// touching the real native uiohook keyboard hook.
export function startContextPolling(
  writer: SessionWriter,
  readContext: () => WindowContext,
  pathStore?: ProgramPathStore,
): () => void {
  let lastContext: WindowContext | null = null;

  function sample(): void {
    const context = readContext();
    if (lastContext === null || !contextsEqual(lastContext, context)) {
      lastContext = context;
      writer.recordContext(context);
      // Piggy-backs on the already-rare "context changed" branch, and is a no-op
      // for a program that's already in the map — so this costs nothing per poll.
      pathStore?.record(context.process, context.path);
    }
  }

  sample();
  const timer = setInterval(sample, CONTEXT_POLL_INTERVAL_MS);
  return () => clearInterval(timer);
}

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
