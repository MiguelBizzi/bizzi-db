import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { CARD_PAGES, DASHBOARD_ONLY, DASHBOARD_PAGES, bucketUrl, dashboardUrl, userUrl, type DashboardPage } from './supabaseLinks';

const REF = 'abcdefghijklmnopqrst';
const BASE = `https://supabase.com/dashboard/project/${REF}`;
const pages = Object.keys(DASHBOARD_PAGES) as DashboardPage[];
const ODD_IDS = ['a b/c', '../../account', '..', '.', 'x?y#z', '100%', '%2e%2e', 'ação', 'a\\..\\b', 'a\nb', '..fotos', "it's (1)"];

describe('dashboard links', () => {
  test('a page is on its own project', () => {
    expect(dashboardUrl(REF, 'home')).toBe(BASE);
    expect(dashboardUrl(REF, 'users')).toBe(`${BASE}/auth/users`);
    expect(dashboardUrl(REF, 'dataApi')).toBe(`${BASE}/integrations/data_api/overview`);
  });

  test('the advisors and the server size open their own pages', () => {
    // `/compute` is another Supabase product, and `/advisors/health` leaves out the security findings.
    expect(dashboardUrl(REF, 'infrastructure')).toBe(`${BASE}/settings/infrastructure`);
    expect(dashboardUrl(REF, 'securityAdvisor')).toBe(`${BASE}/advisors/security`);
    expect(dashboardUrl(REF, 'performanceAdvisor')).toBe(`${BASE}/advisors/performance`);
    expect(CARD_PAGES.security).toContain('securityAdvisor');
    expect(CARD_PAGES.performance).toEqual(expect.arrayContaining(['performanceAdvisor', 'infrastructure']));
  });

  test('an object is named by its encoded id', () => {
    expect(bucketUrl(REF, 'my files/ä?#')).toBe(`${BASE}/storage/files/buckets/my%20files%2F%C3%A4%3F%23`);
    expect(userUrl(REF, '00000000-0000-4000-8000-000000000001')).toBe(
      `${BASE}/auth/users?show=00000000-0000-4000-8000-000000000001`,
    );
  });

  test('a bucket whose id is a dot segment opens the list, as its address would lead elsewhere', () => {
    for (const id of ['.', '..']) expect(bucketUrl(REF, id)).toBe(`${BASE}/storage/files`);
  });

  test('every link stays under the project once the browser reads it', () => {
    const urls = [
      ...pages.map((page) => dashboardUrl(REF, page)),
      ...ODD_IDS.flatMap((id) => [bucketUrl(REF, id), userUrl(REF, id)]),
    ];
    for (const url of urls) {
      const { origin, pathname } = new URL(url);
      expect(origin).toBe('https://supabase.com');
      expect(pathname === `/dashboard/project/${REF}` || pathname.startsWith(`/dashboard/project/${REF}/`)).toBe(true);
    }
  });

  test('no page is in two cards, and the last card repeats only what it explains', () => {
    const listed = Object.values(CARD_PAGES).flat();
    expect(new Set(listed).size).toBe(listed.length);
    for (const { id, pages: explained } of DASHBOARD_ONLY) {
      const repeated = explained.filter((page) => (listed as DashboardPage[]).includes(page));
      expect(repeated.filter((page) => page !== id)).toEqual([]);
    }
  });
});

describe('the opener scope', () => {
  type Scoped = { identifier: string; allow: { url: string }[]; deny: { url: string }[] };
  const { permissions } = JSON.parse(
    readFileSync(new URL('../../src-tauri/capabilities/default.json', import.meta.url), 'utf8'),
  ) as { permissions: (string | Scoped)[] };
  const scope = permissions.find(
    (entry): entry is Scoped => typeof entry !== 'string' && entry.identifier === 'opener:allow-open-url',
  )!;

  /** As the plugin's `glob` crate reads a pattern: `*` and `?` cross slashes, and `[…]` is one character. */
  const matches = (pattern: string, url: string) => {
    const source = pattern.replace(/\[[^\]]+\]|[\s\S]/g, (part) => {
      if (part === '*') return '[\\s\\S]*';
      if (part === '?') return '[\\s\\S]';
      return part.length > 1 ? part.replace(/\\/g, '\\\\') : part.replace(/[.+^${}()|\\\]/]/g, '\\$&');
    });
    return new RegExp(`^${source}$`).test(url);
  };
  const allowed = (url: string) =>
    !scope.deny.some((entry) => matches(entry.url, url)) && scope.allow.some((entry) => matches(entry.url, url));

  test('opens every link the app builds', () => {
    for (const page of pages) expect(allowed(dashboardUrl(REF, page))).toBe(true);
    for (const id of ODD_IDS) {
      expect(allowed(bucketUrl(REF, id))).toBe(true);
      expect(allowed(userUrl(REF, id))).toBe(true);
    }
  });

  test('opens nothing on another host or path', () => {
    for (const url of [
      'https://supabase.com/',
      'https://supabase.com/dashboard/account/tokens',
      'https://supabase.com/dashboard/project',
      `https://supabase.com/dashboard/projects/${REF}`,
      `http://supabase.com/dashboard/project/${REF}`,
      `https://supabase.com.evil.com/dashboard/project/${REF}`,
      `https://evil.com/https://supabase.com/dashboard/project/${REF}`,
      `https://supabase.com@evil.com/dashboard/project/${REF}`,
      `${BASE}/../../account/tokens`,
      `${BASE}/x/..`,
      `${BASE}/..?a=1`,
      `${BASE}/..#a`,
      `${BASE}/x/.. `,
      `${BASE}/x/..\u0000`,
      `${BASE}/x/..\u001f `,
      `${BASE}/%2e%2E/%2E./account`,
      `${BASE}\\..\\..\\account`,
      `${BASE}/.\t./.\n./account`,
    ]) {
      expect({ url, allowed: allowed(url) }).toEqual({ url, allowed: false });
    }
  });
});
