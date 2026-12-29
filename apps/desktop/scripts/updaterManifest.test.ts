import { describe, expect, test } from 'bun:test';
import {
  DARWIN_PLATFORMS,
  LINUX_PLATFORMS,
  WINDOWS_PLATFORMS,
  buildUpdaterManifest,
  unreachablePackages,
  validateUpdaterManifest,
} from './updaterManifest';

const url = (arch: string) =>
  `https://github.com/MiguelBizzi/bizzi-db/releases/download/v0.1.8/Bizzi.DB_${arch}.app.tar.gz`;

const good = {
  version: '0.1.8',
  notes: 'See the assets below',
  pub_date: '2026-10-14T12:00:00Z',
  platforms: {
    'darwin-aarch64': { signature: 'dW50cnVzdGVk', url: url('aarch64') },
    'darwin-x86_64': { signature: 'dW50cnVzdGVk', url: url('x64') },
  },
};

describe('validateUpdaterManifest', () => {
  test('accepts a complete manifest for the tagged version', () => {
    expect(validateUpdaterManifest(good, 'v0.1.8')).toEqual([]);
  });

  test('rejects a manifest that is not an object', () => {
    expect(validateUpdaterManifest(null, 'v0.1.8')).not.toEqual([]);
    expect(validateUpdaterManifest('nope', 'v0.1.8')).not.toEqual([]);
  });

  test('rejects a version that does not match the tag', () => {
    const problems = validateUpdaterManifest({ ...good, version: '0.1.7' }, 'v0.1.8');
    expect(problems.join(' ')).toContain('0.1.7');
  });

  test('requires both macOS architectures', () => {
    const { 'darwin-x86_64': _dropped, ...onlyArm } = good.platforms;
    const problems = validateUpdaterManifest(
      { ...good, platforms: onlyArm },
      'v0.1.8',
    );
    expect(problems.join(' ')).toContain('darwin-x86_64');
  });

  test('rejects an empty signature', () => {
    const problems = validateUpdaterManifest(
      {
        ...good,
        platforms: {
          ...good.platforms,
          'darwin-aarch64': { signature: ' ', url: url('aarch64') },
        },
      },
      'v0.1.8',
    );
    expect(problems.join(' ')).toContain('darwin-aarch64');
    expect(problems.join(' ')).toContain('signature');
  });

  test('requires an https download url', () => {
    const problems = validateUpdaterManifest(
      {
        ...good,
        platforms: {
          ...good.platforms,
          'darwin-x86_64': { signature: 'abc', url: 'http://example.com/a.tar.gz' },
        },
      },
      'v0.1.8',
    );
    expect(problems.join(' ')).toContain('https');
  });

  test('requires windows-x86_64 when the list includes it', () => {
    const problems = validateUpdaterManifest(good, 'v0.1.8', [
      ...DARWIN_PLATFORMS,
      ...WINDOWS_PLATFORMS,
    ]);
    expect(problems).toEqual(['platform windows-x86_64 is missing']);
  });

  test('accepts a manifest that carries all three platforms', () => {
    const full = {
      ...good,
      platforms: {
        ...good.platforms,
        'windows-x86_64': { signature: 'abc', url: 'https://example.com/a-setup.exe' },
      },
    };
    expect(
      validateUpdaterManifest(full, 'v0.1.8', [...DARWIN_PLATFORMS, ...WINDOWS_PLATFORMS]),
    ).toEqual([]);
  });
});

describe('validateUpdaterManifest on Linux', () => {
  const withWindows = {
    ...good,
    platforms: {
      ...good.platforms,
      'windows-x86_64': { signature: 'abc', url: 'https://example.com/a-setup.exe' },
    },
  };

  test('requires both Linux keys when the list includes them', () => {
    const problems = validateUpdaterManifest(withWindows, 'v0.1.8', [
      ...DARWIN_PLATFORMS,
      ...LINUX_PLATFORMS,
    ]);
    expect(problems).toContain('platform linux-x86_64-deb is missing');
    expect(problems).toEqual([
      'platform linux-x86_64 is missing',
      'platform linux-x86_64-deb is missing',
    ]);
  });

  test('accepts the AppImage and .deb entries', () => {
    const full = {
      ...withWindows,
      platforms: {
        ...withWindows.platforms,
        'linux-x86_64': { signature: 'abc', url: 'https://example.com/a.AppImage' },
        'linux-x86_64-deb': { signature: 'abc', url: 'https://example.com/a.deb' },
      },
    };
    expect(
      validateUpdaterManifest(full, 'v0.1.8', [
        ...DARWIN_PLATFORMS,
        ...WINDOWS_PLATFORMS,
        ...LINUX_PLATFORMS,
      ]),
    ).toEqual([]);
  });
});

describe('buildUpdaterManifest', () => {
  const V0_1_32_KEYS = [
    'darwin-aarch64',
    'darwin-aarch64-app',
    'darwin-universal',
    'darwin-universal-app',
    'darwin-x86_64',
    'darwin-x86_64-app',
    'linux-x86_64',
    'linux-x86_64-appimage',
    'linux-x86_64-deb',
    'windows-x86_64',
    'windows-x86_64-nsis',
  ];
  const input = {
    tag: 'v0.1.32',
    version: '0.1.32',
    repo: 'MiguelBizzi/bizzi-db',
    notes: 'What changed',
    pubDate: '2026-12-22T23:55:40.416Z',
    signatures: {
      'Bizzi.DB_0.1.32_universal.app.tar.gz': 'mac',
      'Bizzi.DB_0.1.32_x64-setup.exe': 'windows',
      'Bizzi.DB_0.1.32_amd64.AppImage': 'appimage',
      'Bizzi.DB_0.1.32_amd64.deb': 'deb',
    },
  };

  test('writes the keys v0.1.32 published', () => {
    expect(Object.keys(buildUpdaterManifest(input).platforms).sort()).toEqual(V0_1_32_KEYS);
  });

  test('gives each platform its own signature', () => {
    const { platforms } = buildUpdaterManifest(input);
    expect(platforms['darwin-x86_64'].signature).toBe('mac');
    expect(platforms['windows-x86_64'].signature).toBe('windows');
    expect(platforms['linux-x86_64'].signature).toBe('appimage');
    expect(platforms['linux-x86_64-deb'].signature).toBe('deb');
  });

  test('links the asset on the release page', () => {
    expect(buildUpdaterManifest(input).platforms['linux-x86_64-deb'].url).toBe(
      'https://github.com/MiguelBizzi/bizzi-db/releases/download/v0.1.32/Bizzi.DB_0.1.32_amd64.deb',
    );
  });

  test('carries the version, notes and date the updater shows', () => {
    expect(buildUpdaterManifest(input)).toMatchObject({
      version: '0.1.32',
      notes: 'What changed',
      pub_date: '2026-12-22T23:55:40.416Z',
    });
  });

  test('leaves out a platform that did not build', () => {
    const { 'Bizzi.DB_0.1.32_x64-setup.exe': _failed, ...signatures } = input.signatures;
    const { platforms } = buildUpdaterManifest({ ...input, signatures });
    expect(platforms).not.toHaveProperty('windows-x86_64');
    expect(platforms).toHaveProperty('linux-x86_64');
  });

  test('rejects two assets for the same platform', () => {
    const signatures = { ...input.signatures, 'Bizzi.DB_0.1.31_x64-setup.exe': 'old' };
    expect(() => buildUpdaterManifest({ ...input, signatures })).toThrow('-setup.exe');
  });

  test('rejects an asset it does not know', () => {
    const signatures = { ...input.signatures, 'Bizzi.DB_0.1.32_x64.msi': 'msi' };
    expect(() => buildUpdaterManifest({ ...input, signatures })).toThrow('.msi');
  });
});

describe('unreachablePackages', () => {
  const manifest = {
    platforms: { 'darwin-aarch64': { url: 'https://x/mac' }, 'darwin-x86_64': { url: 'https://x/mac' }, 'linux-x86_64': { url: 'https://x/linux' } },
  };

  test('finds nothing when every package can be downloaded', async () => {
    expect(await unreachablePackages(manifest, async () => 200)).toEqual([]);
  });

  test('names a package the release does not have, once', async () => {
    const asked: string[] = [];
    const status = async (url: string) => {
      asked.push(url);
      return url.endsWith('mac') ? 404 : 200;
    };
    expect(await unreachablePackages(manifest, status)).toEqual(['https://x/mac returned HTTP 404']);
    expect(asked.sort()).toEqual(['https://x/linux', 'https://x/mac']);
  });
});
