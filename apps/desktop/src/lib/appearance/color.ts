export interface Oklch {
  l: number;
  c: number;
  h: number;
}

interface Oklab {
  l: number;
  a: number;
  b: number;
}

type Rgb = [number, number, number];

const HEX = /^#([\da-f]{3}|[\da-f]{6})$/i;
const OKLCH = /^oklch\(\s*(\d*\.?\d+)\s+(\d*\.?\d+)\s+(\d*\.?\d+)\s*\)$/i;
// Below this chroma the hue is rounding noise from the conversion.
const GRAY_CHROMA = 1e-4;
const MAX_CHROMA = 0.5;

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const round = (value: number) => Math.round(value * 1e4) / 1e4;

function toOklab({ l, c, h }: Oklch): Oklab {
  const radians = (h * Math.PI) / 180;
  return { l, a: c * Math.cos(radians), b: c * Math.sin(radians) };
}

function fromOklab({ l, a, b }: Oklab): Oklch {
  const c = Math.hypot(a, b);
  if (c < GRAY_CHROMA) return { l, c: 0, h: 0 };
  return { l, c, h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 };
}

function toLinearRgb(color: Oklch): Rgb {
  const { l, a, b } = toOklab(color);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    clamp(4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_),
    clamp(-1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_),
    clamp(-0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_),
  ];
}

function fromLinearRgb([r, g, b]: Rgb): Oklch {
  const l_ = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m_ = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s_ = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return fromOklab({
    l: 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    a: 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    b: 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  });
}

const linearize = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const encode = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

export function parseColor(value: string): Oklch | null {
  const hex = HEX.exec(value)?.[1];
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join('') : hex;
    const channel = (at: number) => linearize(parseInt(full.slice(at, at + 2), 16) / 255);
    return fromLinearRgb([channel(0), channel(2), channel(4)]);
  }
  const match = OKLCH.exec(value);
  if (!match) return null;
  const color = { l: Number(match[1]), c: Number(match[2]), h: Number(match[3]) };
  return color.l <= 1 && color.c <= MAX_CHROMA ? color : null;
}

/** Whether `text` can still become a hex color by typing on. */
export function isHexStart(text: string): boolean {
  return /^#?[\da-f]{0,6}$/i.test(text.trim());
}

/** Only all six digits count here: deleting `#1a7f5a` passes through `#1a7`, a color of its own. */
export function hexWhileTyping(text: string): string | null {
  return /^#?[\da-f]{6}$/i.test(text.trim()) ? parseHexInput(text) : null;
}

/** Reads a hex color as typed or pasted, with or without the `#`. */
export function parseHexInput(text: string): string | null {
  const digits = text.trim().replace(/^#/, '');
  const color = parseColor(`#${digits}`);
  return color && toHex(color);
}

export function formatOklch({ l, c, h }: Oklch): string {
  return `oklch(${round(l)} ${round(c)} ${round(h)})`;
}

export function toHex(color: Oklch): string {
  const channels = toLinearRgb(color).map((v) =>
    Math.round(clamp(encode(v)) * 255)
      .toString(16)
      .padStart(2, '0')
  );
  return `#${channels.join('')}`;
}

export function mix(a: Oklch, b: Oklch, t: number): Oklch {
  const from = toOklab(a);
  const to = toOklab(b);
  const lerp = (x: number, y: number) => x + (y - x) * t;
  return fromOklab({ l: lerp(from.l, to.l), a: lerp(from.a, to.a), b: lerp(from.b, to.b) });
}

/** What shows where `top`, at `alpha` opacity, covers `bottom`. */
export function composite(top: Oklch, alpha: number, bottom: Oklch): Oklch {
  const under = toLinearRgb(bottom).map(encode);
  const [r, g, b] = toLinearRgb(top).map((v, i) => linearize(encode(v) * alpha + under[i]! * (1 - alpha)));
  return fromLinearRgb([r!, g!, b!]);
}

function luminance(color: Oklch): number {
  const [r, g, b] = toLinearRgb(color);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: Oklch, b: Oklch): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export function readable(color: Oklch, on: Oklch, min: number): Oklch {
  const lighten = color.l === on.l ? on.l <= 0.5 : color.l > on.l;
  const step = lighten ? 0.01 : -0.01;
  let result = color;
  while (contrast(result, on) < min) {
    const l = clamp(round(result.l + step));
    if (l === result.l) break;
    result = { ...result, l };
  }
  return result;
}
