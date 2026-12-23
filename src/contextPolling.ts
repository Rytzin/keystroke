import { contextsEqual, type WindowContext } from './activeWindow';
import type { ProgramPathStore } from './programPaths';
import type { SessionWriter } from './sessionWriter';

export const CONTEXT_POLL_INTERVAL_MS = 3000;

// Runs on its own timer, entirely off the keydown/keyup hot path in hook.ts, so
// polling the foreground window can never add latency to keystroke capture.
// In a file of its own, away from hook.ts, because just importing uiohook-napi
// crashes on a Linux machine with no display, such as the one CI runs on.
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
