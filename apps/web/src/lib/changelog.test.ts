import { describe, expect, test } from 'bun:test';
import {
  CHANGELOG,
  UPCOMING,
  compareVersions,
} from './changelog';
import { parseRelease } from './useLatestRelease';
import rootPackage from '../../../../package.json';
import { readFileSync } from 'node:fs';
import { parseChangelog, renderChangelogData } from '../../scripts/changelogMarkdown';

const readRepoFile = (relative: string) =>
  readFileSync(new URL(relative, import.meta.url), 'utf8');

describe('changelog', () => {
  test('changelog.data.ts is current with CHANGELOG.md', () => {
    const generated = renderChangelogData(parseChangelog(readRepoFile('../../../../CHANGELOG.md')));
    expect(readRepoFile('./changelog.data.ts')).toBe(generated);
  });

  test("the desktop What's New copy is current with CHANGELOG.md", () => {
    const generated = renderChangelogData(parseChangelog(readRepoFile('../../../../CHANGELOG.md')));
    expect(readRepoFile('../../../desktop/src/lib/changelog.data.ts')).toBe(generated);
  });

  test('newest entry is the version this repo ships', () => {
    expect(CHANGELOG[0]?.version).toBe(rootPackage.version);
  });

  test('entries run newest to oldest without overlapping', () => {
    for (let i = 1; i < CHANGELOG.length; i++) {
      const newer = CHANGELOG[i - 1]!;
      const older = CHANGELOG[i]!;
      expect(compareVersions(newer.from ?? newer.version, older.version)).toBeGreaterThan(0);
      expect(newer.date >= older.date).toBe(true);
    }
  });

  test('every entry says something and uses a known kind', () => {
    for (const entry of CHANGELOG) {
      expect(entry.title.length).toBeGreaterThan(0);
      expect(entry.summary.length).toBeGreaterThan(0);
      expect(entry.changes.length).toBeGreaterThan(0);
      for (const change of entry.changes) {
        expect(['new', 'better', 'fixed']).toContain(change.kind);
      }
    }
  });

  test('unreleased notes, when present, are filled in', () => {
    if (!UPCOMING) return;
    expect(UPCOMING.title.length).toBeGreaterThan(0);
    expect(UPCOMING.changes.length).toBeGreaterThan(0);
  });
});

describe('changelog stays high level', () => {
  const MAX_TITLE = 40;
  const MAX_SUMMARY = 120;
  const MAX_BULLETS = 6;
  const MAX_BULLET = 100;

  for (const entry of [...(UPCOMING ? [{ ...UPCOMING, version: 'Unreleased' }] : []), ...CHANGELOG]) {
    test(`${entry.version} is short enough to scan`, () => {
      expect(entry.title.length).toBeLessThanOrEqual(MAX_TITLE);
      expect(entry.summary.length).toBeLessThanOrEqual(MAX_SUMMARY);
      expect(entry.changes.length).toBeLessThanOrEqual(MAX_BULLETS);
      const tooLong = entry.changes.map((c) => c.text).filter((text) => text.length > MAX_BULLET);
      expect(tooLong).toEqual([]);
    });
  }
});

describe('compareVersions', () => {
  test('compares numerically, not as text', () => {
    expect(compareVersions('0.1.10', '0.1.9')).toBeGreaterThan(0);
    expect(compareVersions('0.1.2', '0.1.16')).toBeLessThan(0);
    expect(compareVersions('0.1.16', '0.1.16')).toBe(0);
  });
});

describe('parseRelease', () => {
  test('reads the tag and date from a GitHub release', () => {
    expect(
      parseRelease({ tag_name: 'v0.1.17', published_at: '2026-10-15T10:00:00Z' }),
    ).toEqual({
      version: '0.1.17',
      publishedAt: '2026-10-15T10:00:00Z',
      live: true,
    });
  });

  test('rejects anything that is not a semver tag', () => {
    expect(parseRelease(null)).toBeNull();
    expect(parseRelease({ message: 'rate limit exceeded' })).toBeNull();
    expect(parseRelease({ tag_name: 'nightly' })).toBeNull();
  });
});
