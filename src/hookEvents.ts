import type { RawKeyEvent } from './sessionWriter';

export class KeyRepeatTracker {
  private held = new Set<number>();

  onKeyDown(keycode: number): boolean {
    const isRepeat = this.held.has(keycode);
    this.held.add(keycode);
    return isRepeat;
  }

  onKeyUp(keycode: number): void {
    this.held.delete(keycode);
  }
}

export interface UiohookLikeKeyboardEvent {
  keycode: number;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

export function toRawKeyEvent(
  e: UiohookLikeKeyboardEvent,
  eventType: 'down' | 'up',
  isRepeat: boolean,
): RawKeyEvent {
  return {
    eventType,
    isRepeat,
    shift: e.shiftKey,
    ctrl: e.ctrlKey,
    alt: e.altKey,
    meta: e.metaKey,
    keycode: e.keycode,
  };
}
