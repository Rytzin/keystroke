import { down, inWindow, SPACE, tempDir, writeSessionFile } from '../tests/helpers';
import { startServer } from '../web/server';

// A dashboard over two made-up recordings, for the browser tests.

const KEY_ROWS: Array<[number, string]> = [
  [0x10, 'qwertyuiop'],
  [0x1e, 'asdfghjkl'],
  [0x2c, 'zxcvbnm'],
];
const KEYCODES = new Map(KEY_ROWS.flatMap(([first, letters]) => [...letters].map((letter, i) => [letter, first + i])));

function type(text: string, times: number) {
  const keycodes = [...`${text} `.repeat(times)].map((letter) => KEYCODES.get(letter) ?? SPACE);
  return keycodes.map((keycode) => down(keycode, 100));
}

const dir = tempDir();
writeSessionFile(dir, '20200106T090000000.klog', new Date(2020, 0, 6, 9).getTime(), [
  inWindow('Code.exe', 'notes.md'),
  ...type('the quick brown fox jumps over the lazy dog and a cat', 12),
  inWindow('explorer.exe', 'Downloads'),
  inWindow('Code.exe', 'notes.md'),
  ...type('the quick fox', 5),
]);
writeSessionFile(dir, '20200107T090000000.klog', new Date(2020, 0, 7, 9).getTime(), [
  inWindow('slack.exe', 'general'),
  ...type('hello team lunch', 12),
]);

startServer(dir, Number(process.env.PORT));
