// Key names for the codes uiohook-napi reports: Set-1 keyboard scan codes, one
// byte for most keys plus a prefix byte for the "extended" ones (arrows, the
// navigation cluster, right-side modifiers).

const BASE_KEY_NAMES: Record<number, string> = {
  0x01: 'Esc',
  0x02: '1',
  0x03: '2',
  0x04: '3',
  0x05: '4',
  0x06: '5',
  0x07: '6',
  0x08: '7',
  0x09: '8',
  0x0a: '9',
  0x0b: '0',
  0x0c: '-',
  0x0d: '=',
  0x0e: 'Backspace',
  0x0f: 'Tab',
  0x10: 'Q',
  0x11: 'W',
  0x12: 'E',
  0x13: 'R',
  0x14: 'T',
  0x15: 'Y',
  0x16: 'U',
  0x17: 'I',
  0x18: 'O',
  0x19: 'P',
  0x1a: '[',
  0x1b: ']',
  0x1c: 'Enter',
  0x1d: 'LeftCtrl',
  0x1e: 'A',
  0x1f: 'S',
  0x20: 'D',
  0x21: 'F',
  0x22: 'G',
  0x23: 'H',
  0x24: 'J',
  0x25: 'K',
  0x26: 'L',
  0x27: ';',
  0x28: "'",
  0x29: '`',
  0x2a: 'LeftShift',
  0x2b: '\\',
  0x2c: 'Z',
  0x2d: 'X',
  0x2e: 'C',
  0x2f: 'V',
  0x30: 'B',
  0x31: 'N',
  0x32: 'M',
  0x33: ',',
  0x34: '.',
  0x35: '/',
  0x36: 'RightShift',
  0x37: 'Numpad*',
  0x38: 'LeftAlt',
  0x39: 'Space',
  0x3a: 'CapsLock',
  0x3b: 'F1',
  0x3c: 'F2',
  0x3d: 'F3',
  0x3e: 'F4',
  0x3f: 'F5',
  0x40: 'F6',
  0x41: 'F7',
  0x42: 'F8',
  0x43: 'F9',
  0x44: 'F10',
  0x45: 'NumLock',
  0x46: 'ScrollLock',
  0x47: 'Numpad7',
  0x48: 'Numpad8',
  0x49: 'Numpad9',
  0x4a: 'Numpad-',
  0x4b: 'Numpad4',
  0x4c: 'Numpad5',
  0x4d: 'Numpad6',
  0x4e: 'Numpad+',
  0x4f: 'Numpad1',
  0x50: 'Numpad2',
  0x51: 'Numpad3',
  0x52: 'Numpad0',
  0x53: 'Numpad.',
  0x57: 'F11',
  0x58: 'F12',
};

const EXTENDED_KEY_NAMES: Record<number, string> = {
  0x1c: 'NumpadEnter',
  0x1d: 'RightCtrl',
  0x35: 'Numpad/',
  0x37: 'PrintScreen',
  0x38: 'RightAlt',
  0x47: 'Home',
  0x48: 'Up',
  0x49: 'PageUp',
  0x4b: 'Left',
  0x4d: 'Right',
  0x4f: 'End',
  0x50: 'Down',
  0x51: 'PageDown',
  0x52: 'Insert',
  0x53: 'Delete',
  0x5b: 'LeftWin',
  0x5c: 'RightWin',
  0x5d: 'Menu',
};

// The library is inconsistent about the prefix: 0xE0 for the arrows, 0x0E for
// the other extended keys, and 0xEE for the numpad with Num Lock off.
function lookUpName(keycode: number): string | undefined {
  const lowByte = keycode & 0xff;
  switch (keycode >> 8) {
    case 0x00:
      return BASE_KEY_NAMES[lowByte];
    case 0x0e:
    case 0xe0:
      return EXTENDED_KEY_NAMES[lowByte];
    case 0xee: {
      const name = EXTENDED_KEY_NAMES[lowByte];
      return name && `Numpad${name}`;
    }
    default:
      return undefined;
  }
}

export function keycodeName(keycode: number): string {
  return lookUpName(keycode) ?? `0x${keycode.toString(16).padStart(4, '0')}`;
}

export const SPACE_KEYCODE = 0x0039;
export const BACKSPACE_KEYCODE = 0x000e;

const LETTER_KEYCODES = new Set<number>([
  0x10, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17, 0x18, 0x19, 0x1e, 0x1f, 0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26,
  0x2c, 0x2d, 0x2e, 0x2f, 0x30, 0x31, 0x32,
]);

export function isLetterKey(keycode: number): boolean {
  return LETTER_KEYCODES.has(keycode);
}

const APOSTROPHE_KEYCODE = 0x28;

export function isApostrophe(keycode: number, shift: boolean): boolean {
  return keycode === APOSTROPHE_KEYCODE && !shift;
}

// Punctuation that can directly follow a word in a sentence: , . - ; with
// Shift up, and ! ) : " ? with Shift down.
const PLAIN_PUNCTUATION = new Set<number>([0x33, 0x34, 0x0c, 0x27]);
const SHIFTED_PUNCTUATION = new Set<number>([0x02, 0x0b, 0x27, APOSTROPHE_KEYCODE, 0x35]);

export function isSentencePunctuation(keycode: number, shift: boolean): boolean {
  return (shift ? SHIFTED_PUNCTUATION : PLAIN_PUNCTUATION).has(keycode);
}

const SHIFT_KEYCODES = new Set<number>([0x2a, 0x36]);

export function isShiftKey(keycode: number): boolean {
  return SHIFT_KEYCODES.has(keycode);
}
