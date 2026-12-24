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
import {
  architecture,
  comparedClients,
  cta,
  databases,
  faq,
  features,
  fit,
  pillars,
  sharedCapabilities,
} from './content';
import { meta as ptBRMeta } from '../locales/pt-BR/meta';
import { meta as esMeta } from '../locales/es/meta';
import { meta as enMeta } from '../locales/en/meta';
import { CHANGELOG } from './changelog';
import { translatorFor } from '../i18n';

const { t } = translatorFor('en');
const DATABASES = databases(t);
const DOWNLOAD_PLATFORMS = downloadPlatforms(t);
const CTA = cta(t);
const ENGINES = ['PostgreSQL', 'MySQL', 'SQL Server', 'MongoDB', 'Supabase'];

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
    ...comparedClients(t).flatMap((client) => Object.values(client)),
    ...fit(t).good,
    ...fit(t).notYet,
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
    for (const engine of ENGINES) {
      expect(answer).toContain(engine);
    }
  });

  test('compares with named clients and links each one', () => {
    const clients = comparedClients(t);
    expect(clients.map((client) => client.name)).toEqual([
      'Bizzi DB',
      'DBeaver Community',
      'TablePlus',
      'Beekeeper Studio Community',
      'pgAdmin 4',
    ]);
    for (const client of clients) expect(client.url).toStartWith('https://');
    for (const engine of ENGINES) expect(clients[0]!.engines).toContain(engine);
  });

  test('says when to choose something else', () => {
    expect(fit(t).good.length).toBeGreaterThanOrEqual(3);
    expect(fit(t).notYet.length).toBeGreaterThanOrEqual(3);
  });

  test('has a card for every supported database', () => {
    expect(DATABASES.map((db) => db.id)).toEqual(['postgres', 'mysql', 'sqlserver', 'supabase', 'mongodb']);
    for (const db of DATABASES) {
      expect(db.highlights.length).toBeGreaterThan(0);
    }
  });

  test('does not claim SQL-only features for every engine', () => {
    for (const chip of sharedCapabilities(t)) {
      expect(chip).not.toMatch(/SQL editor|schema designer|ERD/i);
    }
  });

  test.each([enMeta, ptBRMeta, esMeta])('says what it is within search result lengths: $title', (meta) => {
    for (const engine of ['Postgres', 'MySQL', 'SQL Server']) {
      expect(meta.title).toContain(engine);
    }
    expect(meta.title).toMatch(/client/i);
    for (const engine of ENGINES) {
      expect(meta.description).toContain(engine);
    }
    expect(meta.description).toMatch(/open[ -]source/);
    expect(meta.title.length).toBeLessThanOrEqual(60);
    expect(meta.description.length).toBeLessThanOrEqual(160);
  });

  test('does not promise an SSH tunnel to addresses that cannot use one', () => {
    for (const locale of ['en', 'pt-BR', 'es'] as const) {
      const answer = faq(translatorFor(locale).t)[3]?.a ?? '';
      expect(answer).toContain('mongodb+srv');
      expect(answer).toContain('MongoDB');
    }
  });

  // The app inserts new rows and creates new indexes on confirmation, without staging them.
  test.each([
    ['en', /new rows.*confirm/i, /index/i],
    ['pt-BR', /linhas novas.*confirma/i, /índice/i],
    ['es', /filas nuevas.*confirma/i, /índice/i],
  ] as const)('does not promise in %s that new rows and indexes wait for review', (locale, newRows, index) => {
    const translate = translatorFor(locale).t;
    const production = faq(translate)[7]!.a;
    expect(production).toMatch(newRows);
    expect(production).toMatch(index);
    expect(features(translate)[0]!.body).toMatch(newRows);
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
    expect(html).toContain(`<title>${SITE_TITLE.replace('&', '&amp;')}</title>`);
    expect(html).toContain(`content="${SITE_DESCRIPTION}"`);
    for (const engine of ENGINES) {
      expect(html).toContain(engine);
    }
    expect(html).toContain('og:title');
    expect(html).toContain('twitter:card');
    expect(html).not.toContain('1.4.2');
    expect(html.toLowerCase()).not.toContain('homebrew');
  });
});
