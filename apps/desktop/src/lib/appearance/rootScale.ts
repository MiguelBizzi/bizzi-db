const BASE_ROOT_PX = 16;

const rootFontSize = () => getComputedStyle(document.documentElement).fontSize;

/** How far the interface size has scaled rem, for pixel values that must follow it. */
export function rootScale(fontSize: () => string = rootFontSize): number {
  const px = parseFloat(fontSize());
  return px > 0 ? px / BASE_ROOT_PX : 1;
}
