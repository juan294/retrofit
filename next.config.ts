import type { NextConfig } from "next";
import { BUNDLE_FONTS } from "./src/lib/bundle/font-assets";
import { checkProductionBuild } from "./src/lib/build-config";
import { PEER_SHARED_ASSETS } from "./src/lib/peer/assets";
import { peerRewrites } from "./src/lib/peer/rewrites";
import { PUBLISHED_ASSETS } from "./src/lib/publish/assets";
import { staticSecurityHeaders } from "./src/lib/security/headers";

// A production build with a missing or malformed variable fails here, so the deployment before it keeps serving.
checkProductionBuild(process.env);

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // /api/version reports the commit the build was made from (vercel deploy --build-env BUILD_COMMIT=<sha>).
  env: { BUILD_COMMIT: process.env.BUILD_COMMIT ?? "" },
  reactStrictMode: true,
  typescript: { tsconfigPath: "tsconfig.build.json" },
  // The private artifact route reads the install bundle assets from disk.
  outputFileTracingIncludes: {
    "/p/**": [
      "./public/preview-assets/**/*", "./public/site-assets/**/*", "./public/runtime/**/*",
      "./tools/agentic-web/templates/assistant.css", "./public/brand/runtime-icons.js",
      ...BUNDLE_FONTS.map(([, source]) => `./${source}`),
    ],
    // A published site's agent files: content-actions.js, the bridge page and its runtime modules.
    "/s/**": [...PUBLISHED_ASSETS.values()].map((file) => `./public/${file}`),
    // The demo-harbor peer route reads its static site from disk.
    "/peer/[...path]": [
      "./peers/demo-harbor/public/**/*", "./peers/demo-harbor/public/.well-known/*",
      ...[...PEER_SHARED_ASSETS.values()].map((file) => `./${file}`),
    ],
  },
  async headers() {
    return staticSecurityHeaders();
  },
  // The peer host serves only its own site, including paths the request hook does not see.
  async rewrites() {
    return { beforeFiles: peerRewrites(), afterFiles: [], fallback: [] };
  },
};

export default nextConfig;
