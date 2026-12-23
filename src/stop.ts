import { defaultLockPath, stopInstance } from './instanceLock';

const MESSAGES = {
  'not-running': 'Not running.',
  stopped: 'Stopped recording. Everything typed so far is saved.',
  killed: 'The logger did not respond, so it was forced to stop. Up to a second of typing may be lost.',
};

console.log(MESSAGES[await stopInstance(defaultLockPath())]);
