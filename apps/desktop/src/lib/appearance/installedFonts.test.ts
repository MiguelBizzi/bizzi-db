import { describe, expect, test } from 'bun:test';
import type { SystemFont } from '@db/shared';
import { createInstalledFonts } from './installedFonts';

const FONTS: SystemFont[] = [{ family: 'Menlo', monospaced: true }];

function setup() {
  const scans: PromiseWithResolvers<SystemFont[]>[] = [];
  const load = createInstalledFonts(() => {
    const scan = Promise.withResolvers<SystemFont[]>();
    scans.push(scan);
    return scan.promise;
  });
  return { load, scans };
}

describe('createInstalledFonts', () => {
  test('scans nothing until asked', () => {
    expect(setup().scans).toHaveLength(0);
  });

  test('keeps the list for later visits', async () => {
    const { load, scans } = setup();
    const first = load();
    scans[0]!.resolve(FONTS);
    expect(await first).toBe(FONTS);
    expect(await load()).toBe(FONTS);
    expect(scans).toHaveLength(1);
  });

  test('shares a scan that is still running', async () => {
    const { load, scans } = setup();
    const visits = [load(), load()];
    expect(scans).toHaveLength(1);
    scans[0]!.resolve(FONTS);
    expect(await Promise.all(visits)).toEqual([FONTS, FONTS]);
  });

  test('scans again only after a failure', async () => {
    const { load, scans } = setup();
    const visits = Promise.allSettled([load(), load()]);
    scans[0]!.reject(new Error('no fonts'));
    expect((await visits).map(({ status }) => status)).toEqual(['rejected', 'rejected']);
    const retry = load();
    expect(scans).toHaveLength(2);
    scans[1]!.resolve(FONTS);
    expect(await retry).toBe(FONTS);
    await load();
    expect(scans).toHaveLength(2);
  });
});
