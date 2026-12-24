import { describe, expect, test } from 'bun:test';
import { composite, contrast, formatOklch, mix, parseColor, hexWhileTyping, isHexStart, parseHexInput, readable, toHex, type Oklch } from './color';

const white: Oklch = { l: 1, c: 0, h: 0 };
const black: Oklch = { l: 0, c: 0, h: 0 };

describe('parseColor', () => {
  test('reads hex in both lengths', () => {
    expect(parseColor('#fff')!.l).toBeCloseTo(1, 4);
    expect(parseColor('#fff')!.c).toBe(0);
    expect(parseColor('#FFFFFF')).toEqual(parseColor('#fff'));
  });

  test('reads oklch', () => {
    expect(parseColor('oklch(0.5 0.1 200)')).toEqual({ l: 0.5, c: 0.1, h: 200 });
    expect(parseColor('oklch(.5 0 0)')).toEqual({ l: 0.5, c: 0, h: 0 });
  });

  test('rejects everything else', () => {
    for (const value of ['', 'red; } body {', 'red', '#ff', '#ffff', 'oklch(0.5 0.1)', 'oklch(0.5 0.1 200 / 50%)', '#fff; x'])
      expect(parseColor(value)).toBeNull();
  });
});

describe('parseHexInput', () => {
  test('reads what people type or paste, as six lowercase digits', () => {
    for (const text of ['#aabbcc', 'AABBCC', ' #abc ', 'abc']) expect(parseHexInput(text)).toBe('#aabbcc');
  });

  test('rejects the rest', () => {
    for (const text of ['', '#', '#ab', '#abcd', '#abcde', '#abcdef0', '#ggg', 'red', 'oklch(0.5 0.1 200)'])
      expect(parseHexInput(text)).toBeNull();
  });
});

describe('typing a hex color', () => {
  test('deleting a color digit by digit and typing another applies only whole colors', () => {
    const steps = ['#1a7f5', '#1a7f', '#1a7', '#1a', '#1', '#', '', '2', '22', '225', '2255', '2255c', '2255cc'];
    expect(steps.map(hexWhileTyping).filter((hex) => hex !== null)).toEqual(['#2255cc']);
  });

  test('three digits count once the field is left', () => {
    expect(hexWhileTyping('#1a7')).toBeNull();
    expect(parseHexInput('#1a7')).toBe('#11aa77');
  });

  test('tells an unfinished color from one that cannot become valid', () => {
    for (const text of ['', '#', '1a', ' #1a7f ', '#1a7f5a']) expect(isHexStart(text)).toBe(true);
    for (const text of ['#1g', 'red', '##1', '#1a7f5a0', '#1a 7f']) expect(isHexStart(text)).toBe(false);
  });
});

describe('formatting', () => {
  test('formatOklch round-trips', () => {
    expect(formatOklch({ l: 0.1797, c: 0.0043, h: 308.1928 })).toBe('oklch(0.1797 0.0043 308.1928)');
  });

  test('toHex returns the original hex', () => {
    for (const hex of ['#c2703d', '#000000', '#ffffff', '#1a7f5a']) expect(toHex(parseColor(hex)!)).toBe(hex);
  });

  test('toHex clamps out-of-gamut colors', () => {
    expect(toHex({ l: 0.7, c: 0.4, h: 150 })).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('mix', () => {
  test('interpolates in OKLab', () => {
    expect(mix(black, white, 0.25).l).toBeCloseTo(0.25, 6);
    const red = { l: 0.6, c: 0.2, h: 0 };
    const cyan = { l: 0.6, c: 0.2, h: 180 };
    expect(mix(red, cyan, 0.5).c).toBeCloseTo(0, 6);
    expect(mix(red, cyan, 0).h).toBeCloseTo(0, 6);
  });
});

describe('contrast', () => {
  test('is 21 between white and black, in any order', () => {
    expect(contrast(white, black)).toBeCloseTo(21, 2);
    expect(contrast(black, white)).toBeCloseTo(21, 2);
  });
});

describe('readable', () => {
  test('keeps a color that already passes', () => {
    expect(readable(black, white, 4.5)).toBe(black);
  });

  test('darkens mid-gray on white until it passes, keeping chroma and hue', () => {
    const gray = { l: 0.7, c: 0.02, h: 90 };
    const fixed = readable(gray, white, 4.5);
    expect(contrast(fixed, white)).toBeGreaterThanOrEqual(4.5);
    expect(fixed.l).toBeLessThan(gray.l);
    expect([fixed.c, fixed.h]).toEqual([0.02, 90]);
  });

  test('lightens on a dark background', () => {
    const fixed = readable({ l: 0.4, c: 0, h: 0 }, black, 4.5);
    expect(fixed.l).toBeGreaterThan(0.4);
    expect(contrast(fixed, black)).toBeGreaterThanOrEqual(4.5);
  });

  test('stops at the end of the scale when the ratio is unreachable', () => {
    expect(readable({ l: 0.6, c: 0, h: 0 }, { l: 0.5, c: 0, h: 0 }, 21).l).toBe(1);
    expect(readable({ l: 0.4, c: 0, h: 0 }, { l: 0.5, c: 0, h: 0 }, 21).l).toBe(0);
  });
});

test('rejects lightness and chroma no screen color has', () => {
  for (const value of ['oklch(99 9 0)', 'oklch(1.01 0 0)', 'oklch(0.5 0.51 0)']) expect(parseColor(value)).toBeNull();
  expect(parseColor('oklch(1 0.5 0)')).toEqual({ l: 1, c: 0.5, h: 0 });
});

test('composite blends in sRGB, as the browser paints a translucent color', () => {
  expect(toHex(composite(white, 0.6, black))).toBe('#999999');
  expect(toHex(composite(white, 0, black))).toBe('#000000');
});
