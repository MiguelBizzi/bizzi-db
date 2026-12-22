import { describe, expect, test } from 'bun:test';
import {
  PRODUCT_NAME,
  RELEASES_URL,
  REPO_URL,
  SITE_DESCRIPTION,
  SITE_TITLE,
  VERSION,
  detectPreferredPlatform,
  downloadPlatforms,
} from './site';
import rootPackage from '../../../../package.json';
import { architecture, cta, databases, faq, features, pillars } from './content';
import { CHANGELOG } from './changelog';
import { translatorFor } from '../i18n';

const { t } = translatorFor('en');
const DATABASES = databases(t);
const DOWNLOAD_PLATFORMS = downloadPlatforms(t);
const CTA = cta(t);

const BANNED = [
  'homebrew',
  'brew install',
  'winget',
  'yay -s',
  'web studio',
  'interactive studio',
  'mariadb',
  'clickhouse',
  'turso',
  'redis',
  'duckdb',
  'gemini',
  '1.4.2',
  'nsis',
];

function publishedCopy(): string {
  return [
    PRODUCT_NAME,
    VERSION,
    SITE_TITLE,
    SITE_DESCRIPTION,
    ...DATABASES.flatMap((item) => [item.name, item.body, ...item.highlights]),
    ...pillars(t).flatMap((item) => [item.title, item.body, item.footnote]),
    ...features(t).flatMap((item) => [item.title, item.body]),
    ...architecture(t).flatMap((item) => [item.title, item.body]),
    ...faq(t).flatMap((item) => [item.q, item.a]),
    CTA.title,
    CTA.emphasis,
    CTA.body,
    ...CHANGELOG.flatMap((entry) => [
      entry.title,
      entry.summary,
      ...entry.changes.map((change) => change.text),
    ]),
  ]
    .join('\n')
    .toLowerCase();
}

describe('site', () => {
  test('falls back to the lockstep release version', () => {
    expect(PRODUCT_NAME).toBe('Bizzi DB');
    expect(VERSION).toBe(rootPackage.version);
  });

  test('download URLs point at GitHub latest releases', () => {
    expect(REPO_URL).toBe('https://github.com/MiguelBizzi/bizzi-db');
    expect(RELEASES_URL).toBe(
      'https://github.com/MiguelBizzi/bizzi-db/releases/latest',
    );
    expect(DOWNLOAD_PLATFORMS).toHaveLength(3);
    for (const platform of DOWNLOAD_PLATFORMS) {
      expect(platform.href).toBe(RELEASES_URL);
    }
    expect(DOWNLOAD_PLATFORMS.map((p) => p.id)).toEqual(['macos', 'windows', 'linux']);
    expect(DOWNLOAD_PLATFORMS[0]?.detail).toContain('DMG');
    expect(DOWNLOAD_PLATFORMS[2]).toMatchObject({ label: 'Linux', detail: '.deb · AppImage' });
    expect(DOWNLOAD_PLATFORMS[1]).toMatchObject({ label: 'Windows', detail: 'x64 installer' });
  });

  test('does not advertise package-manager installers', () => {
    const hrefs = DOWNLOAD_PLATFORMS.map((p) => p.href).join(' ');
    expect(hrefs.toLowerCase()).not.toContain('brew');
    expect(hrefs.toLowerCase()).not.toContain('winget');
  });

  test('detects a preferred download platform from the user agent', () => {
    expect(
      detectPreferredPlatform(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      ),
    ).toBe('macos');
    expect(
      detectPreferredPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'),
    ).toBe('windows');
    expect(detectPreferredPlatform('Mozilla/5.0 (X11; Linux x86_64)')).toBe(
      'linux',
    );
    expect(
      detectPreferredPlatform('Mozilla/5.0 (Linux; Android 14; Pixel 8)'),
    ).toBe('macos');
  });
});

describe('content', () => {
  test('does not claim features or installers we do not ship', () => {
    const copy = publishedCopy();
    for (const phrase of BANNED) {
      expect(copy).not.toContain(phrase);
    }
  });

  test('describes Postgres, MySQL, SQL Server, Rust, and Tauri', () => {
    const copy = publishedCopy();
    expect(copy).toContain('postgres');
    expect(copy).toContain('mysql');
    expect(copy).toContain('sql server');
    expect(copy).toContain('rust');
    expect(copy).toContain('tauri');
  });

  test('answers which databases are supported with every engine', () => {
    const answer = faq(t)[0]?.a ?? '';
    for (const engine of ['PostgreSQL', 'MySQL', 'SQL Server', 'MongoDB', 'Supabase']) {
      expect(answer).toContain(engine);
    }
  });

  test('lists PostgreSQL, MySQL, SQL Server, and Supabase as supported databases', () => {
    expect(DATABASES.map((db) => db.id)).toEqual(['postgres', 'mysql', 'sqlserver', 'supabase']);
    for (const db of DATABASES) {
      expect(db.highlights.length).toBeGreaterThan(0);
    }
    expect(SITE_TITLE).toContain('SQL Server');
    expect(SITE_DESCRIPTION).toContain('SQL Server');
    expect(SITE_TITLE).toContain('MySQL');
    expect(SITE_DESCRIPTION).toContain('MySQL');
  });

  test('cta says the product is free and completely free', () => {
    const headline = `${CTA.title} ${CTA.emphasis}`.toLowerCase();
    expect(headline).toContain('free');
    expect(headline).toContain('completely free');
    expect(CTA.body.toLowerCase()).toContain('free');
  });
});

describe('index.html SEO', () => {
  test('declares a build-time version, JSON-LD, and GitHub releases', async () => {
    const html = await Bun.file(
      new URL('../../index.html', import.meta.url),
    ).text();
    expect(html).toContain('softwareVersion": "%APP_VERSION%"');
    expect(html).toContain('SoftwareApplication');
    expect(html).toContain(
      'https://github.com/MiguelBizzi/bizzi-db/releases/latest',
    );
    expect(html).toContain('PostgreSQL');
    expect(html).toContain('MySQL');
    expect(html).toContain('SQL Server');
    expect(html).toContain('Tauri');
    expect(html).toContain('og:title');
    expect(html).toContain('twitter:card');
    expect(html).not.toContain('1.4.2');
    expect(html.toLowerCase()).not.toContain('homebrew');
  });
});
