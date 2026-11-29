# Retrofit

Add an AI assistant to an existing website without rebuilding it.

[![CI](https://github.com/juan294/retrofit/actions/workflows/ci.yml/badge.svg?branch=develop)](https://github.com/juan294/retrofit/actions/workflows/ci.yml)
[![Apache 2.0 license](https://img.shields.io/badge/license-Apache%202.0-blue)](LICENSE)
[![GitHub release](https://img.shields.io/github/v/release/juan294/retrofit)](https://github.com/juan294/retrofit/releases/latest)

Give Retrofit a public URL. It shows how well AI agents can read the site, previews a browser-based assistant that answers from its pages, and produces files you can install on a site you own.

<a href="https://chapa.thecreativetoken.com/u/juan294"><img src="https://chapa.thecreativetoken.com/u/juan294/badge.svg" alt="Juan González’s Chapa impact badge" width="100%" /></a>

## Get started

1. Open [Retrofit](https://retrofit.thecreativetoken.com) and enter your site’s address.
2. Review the score and try the assistant in the preview.
3. Download the bundle and follow its install instructions. You can also verify ownership and publish the assistant on Retrofit.

For the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/), judges can redeem their code on [the judges page](https://retrofit.thecreativetoken.com/judges).

## Documentation

- [Project briefing](docs/briefing.md) and [technical overview](docs/technical-overview.md)
- [Agent manifest](https://retrofit.thecreativetoken.com/agent-manifest.json) and [crawler documentation and `GET /api/score`](https://retrofit.thecreativetoken.com/bot)
- Run `pnpm dev` to work locally. See the [development rules](AGENTS.md), [local verifier](.rpi/scripts/rpi-verify.py), and [release procedure](docs/release/release-playbook.md).

## License

[Apache-2.0](LICENSE). The [NOTICE](NOTICE) credits the vendored runtime from the [Open Agentic Web project](https://github.com/cognizant-ai-labs/agentic-web).
