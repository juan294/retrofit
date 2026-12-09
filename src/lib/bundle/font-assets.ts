// The hosted page declares the same four faces as literal next/font sources in src/app/fonts.ts.
const archivo = "node_modules/@fontsource-variable/archivo";
const mono = "node_modules/@fontsource/ibm-plex-mono";
const archivoFile = "archivo-latin-wdth-normal.woff2";

/** Installed filename and package source, shared by the ZIP builder and its Next.js route trace. */
export const BUNDLE_FONTS: ReadonlyArray<readonly [string, string]> = [
  [archivoFile, `${archivo}/files/${archivoFile}`],
  ...[400, 500, 600].map(weight => {
    const name = `ibm-plex-mono-latin-${weight}-normal.woff2`;
    return [name, `${mono}/files/${name}`] as const;
  }),
  ["archivo-LICENSE.txt", `${archivo}/LICENSE`],
  ["ibm-plex-mono-LICENSE.txt", `${mono}/LICENSE`],
];
