import { describe, expect, test } from 'bun:test';
import { tEn } from '../i18n';
import type { AppUpdateStatus } from './appUpdate';
import { updateStatusCopy } from './updateStatusCopy';

const release = { version: '0.2.0', notes: '' };

const CASES: [string, AppUpdateStatus, string][] = [
  ['idle', { phase: 'idle' }, 'Bizzi DB checks for updates automatically and downloads them in the background.'],
  ['checking', { phase: 'checking' }, 'Checking for updates…'],
  ['up to date', { phase: 'upToDate' }, "You're on the latest version."],
  ['available', { phase: 'available', ...release }, 'Version 0.2.0 is available.'],
  ['downloading', { phase: 'downloading', ...release, received: 50, total: 200 }, 'Downloading update… 25%'],
  ['downloading an unknown size', { phase: 'downloading', ...release, received: 50, total: null }, 'Downloading update…'],
  ['ready', { phase: 'ready', ...release }, 'Version 0.2.0 is downloaded. Restart to finish updating.'],
  ['installing', { phase: 'installing' }, 'Installing update. The app will restart.'],
  ['failed check', { phase: 'error', stage: 'check', message: 'offline' }, "Couldn't check for updates: offline"],
  ['failed download', { phase: 'error', stage: 'download', message: 'offline' }, "Couldn't download the update: offline"],
  ['failed install', { phase: 'error', stage: 'install', message: 'denied' }, "Couldn't install the update: denied"],
];

describe('updateStatusCopy', () => {
  for (const [name, status, copy] of CASES) {
    test(name, () => expect(updateStatusCopy(status, tEn)).toBe(copy));
  }
});
