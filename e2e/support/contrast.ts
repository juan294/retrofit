import type { Locator } from "@playwright/test";

/**
 * WCAG contrast of a text element against the first opaque background behind it.
 */
export async function contrastOf(el: Locator): Promise<{ ratio: number; color: string; background: string }> {
  return el.evaluate((node) => {
    const parse = (c: string) => {
      const m = c.match(/^rgba?\(([^)]+)\)$/);
      const parts = m?.[1]?.split(/[ ,/]+/).filter(Boolean).map(Number) ?? [];
      if (parts.length < 3 || parts.some(Number.isNaN)) return null;
      const [r = 0, g = 0, b = 0, a = 1] = parts;
      return { r, g, b, a };
    };
    const luminance = ({ r, g, b }: { r: number; g: number; b: number }) => {
      const lin = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    };
    const color = getComputedStyle(node as Element).color;
    let background = "";
    for (let cur: Element | null = node as Element; cur; cur = cur.parentElement) {
      const bg = getComputedStyle(cur).backgroundColor;
      const parsed = parse(bg);
      // A format the parser cannot read (color(), oklch()) must fail the test, never be skipped as transparent.
      if (!parsed) throw new Error(`Unparsed background: ${bg}`);
      if (parsed.a >= 1) {
        background = bg;
        break;
      }
    }
    const fg = parse(color);
    const back = parse(background || "rgb(255, 255, 255)");
    if (!fg || !back) throw new Error(`Unparsed colors: ${color} on ${background}`);
    const [l1, l2] = [luminance(fg), luminance(back)];
    return { ratio: (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05), color, background };
  });
}
