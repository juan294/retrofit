# Larch & Loaf Bakery

This is the fictional bakery used in the Retrofit demo. The before site uses only HTML and CSS. The two form functions return a receipt for demonstration purposes. They do not store entries or send email.

Start the disposable local fixture from the Retrofit repository root.

```sh
node tools/demo/bakery-server.mjs
```

Open `http://127.0.0.1:3012/`. Stop the fixture with Ctrl-C when finished. To test an extracted Retrofit bundle over the bakery site, pass its `site/` directory.

```sh
node tools/demo/bakery-server.mjs --installed /absolute/path/to/extracted-bundle/site
```

The server uses the bundle's sibling `hosting/vercel-headers.json` for its exact response header rules. For a merged copy of the bakery, use `--public` to point to the copied web root and `--headers` to point to its Vercel configuration. Tests can create and close their own server with `createBakeryServer({ installed, publicDir, hostingConfig })`.

For the camera install, copy the contents of the downloaded `site/` directory into this project's `public/` directory, including `.well-known/`. Merge the bundle's Vercel headers into `vercel.json`. Add a link to `/assistant/` in the bakery's navigation for the after state.

The bakery uses a separate Vercel project without a connected Git repository. The release runbook records the approvals for the project, domain and production deployments. The two files under `api/` are Vercel entry points. Their shared implementations live under `lib/` so Vercel does not expose them as separate functions.
