# ldev

`ldev` is a local development environment manager for developers, coding
agents, and automation. It keeps one registry of local ports and reverse-proxy
routes, renders Traefik configuration from that registry, and exposes the same
controls through a CLI, REST API, and MCP stdio server.

The default route format is:

```text
http://<thing>.ldev.localhost:8080
```

## Quick Start

```bash
npm test
bin/ldev add demo --port 5173
bin/ldev up
```

## Homebrew

Install the latest release directly from the formula:

```bash
brew install https://git.hnsn.dev/auhanson/ldev/raw/branch/master/Formula/ldev.rb
```

Install the latest `master` build:

```bash
brew install --HEAD https://git.hnsn.dev/auhanson/ldev/raw/branch/master/Formula/ldev.rb
```

Start the REST API with Homebrew services:

```bash
brew services start ldev
```

Or install the bundled LaunchAgent:

```bash
ldev-install-launch-agent
```

Install the REST API as a macOS LaunchAgent:

```bash
scripts/install-launch-agent
```

See `AGENTS.md` for automation/developer operating rules and LaunchAgent
details.

Use `--allow-in-use` when adopting a dev server that is already listening on
the target port:

```bash
bin/ldev add demo --port 5173 --allow-in-use
```

## Commands

```text
ldev list
ldev add <name> --port <local-port> [--host 127.0.0.1] [--route-host name.ldev.localhost] [--allow-in-use]
ldev remove <name>
ldev reserve-port --port <port> --owner <name> [--purpose text] [--host 127.0.0.1]
ldev release-port <port>
ldev render
ldev up
ldev down
```

## REST API

Run the API with:

```bash
npm start
```

Default endpoint: `http://127.0.0.1:3377`.

- `GET /health`
- `GET /api/things`
- `GET /api/things/:name`
- `POST /api/things`
- `DELETE /api/things/:name`
- `POST /api/ports/reservations`
- `DELETE /api/ports/reservations/:port`
- `POST /api/traefik/render`
- `POST /api/traefik/up`
- `POST /api/traefik/down`

## MCP

Run the stdio MCP server with:

```bash
bin/ldev-mcp
```

Provided tools:

- `ldev_list_things`
- `ldev_add_thing`
- `ldev_remove_thing`
- `ldev_reserve_port`
- `ldev_release_port`
- `ldev_render_traefik`

## State

By default, state and generated Traefik files live under:

```text
~/.local/share/ldev
```

Set `LDEV_HOME` to relocate all generated state for tests or alternate
instances.

`ldev up` runs the local `traefik` binary directly. Install Traefik separately
or set `LDEV_TRAEFIK_BIN` to an executable path.
