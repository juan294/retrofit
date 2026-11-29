// The badge takes a score and nothing else. No site text reaches the image.
function badgeLine(score: number | null): string {
  return `Agent-ready ${score === null ? "check" : `${score}/100`} · verified by Retrofit`;
}

/** The Field Inspection badge uses fixed colors and dimensions on any page. */
export function badgeSvg(score: number | null): string {
  const valid = typeof score === "number" && Number.isInteger(score) && score >= 0 && score <= 100 ? score : null;
  const line = badgeLine(valid);
  const font = 'font-family="system-ui, sans-serif" font-weight="700"';
  const mark = valid === null
    ? '<path d="m16 22 7 7 14-14" fill="none" stroke="#0e0e0e" stroke-width="4"/>'
    : `<text x="26" y="30" fill="#0e0e0e" ${font} font-size="23" text-anchor="middle" textLength="${String(valid).length * 13}" lengthAdjust="spacingAndGlyphs">${valid}</text>`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="202" height="44" viewBox="0 0 202 44" role="img" aria-label="${line}">`,
    `<title>${line}</title>`,
    '<rect width="202" height="44" fill="#0e0e0e"/>',
    '<rect x="3" y="3" width="46" height="38" fill="#26efe9"/>',
    mark,
    `<text x="60" y="18" fill="#f0f1f0" ${font} font-size="11" textLength="${valid === null ? 118 : 82}" lengthAdjust="spacingAndGlyphs">AGENT-READY${valid === null ? " CHECK" : ""}</text>`,
    `<text x="60" y="32" fill="#f0f1f0" ${font} font-size="10" textLength="112" lengthAdjust="spacingAndGlyphs">VERIFIED BY RETROFIT</text>`,
    "</svg>",
  ].join("");
}
