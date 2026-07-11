# ldev

`ldev` is a local development environment manager for developers, coding
agents, and automation systems. It gives every local service one registry, one
port-reservation workflow, and one Traefik-backed URL scheme.

Use it when you want local web apps, APIs, dashboards, MCP servers, or agent
workspaces to be discoverable without guessing which process owns which port.

```text
http://<thing>.ldev.localhost:8080
```

## Why ldev?

Local development gets messy quickly:

- multiple projects compete for the same ports
- agents start servers without a shared inventory
- URLs change depending on framework defaults
- reverse-proxy configuration drifts away from reality
- nobody knows which local environments are currently registered

`ldev` keeps that state in one place. It stores a small local registry,
generates Traefik configuration from that registry, and exposes the same
controls through a CLI, REST API, and MCP stdio server.

## Features

- **Port reservations**: reserve ports before starting services.
- **Named environments**: register a local service as a `thing`.
- **Stable local URLs**: route `thing.ldev.localhost` through Traefik.
- **No containers required**: `ldev up` runs the local `traefik` binary
  directly.
- **Automation friendly**: use the REST API or MCP tools from coding agents.
- **Human friendly CLI**: TTY sessions print readable summaries; scripts and
  pipes get JSON, and `--json` forces JSON.
- **Plugin hooks**: run integrations when environments are added, updated, or
  deleted.
- **Pi-hole DNS integration**: optionally create and remove local DNS entries
  for registered environments.
- **macOS service support**: run the REST API with Homebrew services or the
  bundled LaunchAgent helper.
- **Plain local persistence**: state is stored as JSON under your user profile.

## Installation

### Homebrew

```bash
brew tap berdon/ldev https://github.com/berdon/homebrew-ldev.git
brew install ldev
```

For the latest `master` build:

```bash
brew install --HEAD ldev
```

Homebrew installs `node` and `traefik` dependencies when needed.

### From Source

```bash
git clone https://github.com/berdon/ldev.git
cd ldev
npm test
```

Run commands from the repository with `bin/ldev` and `bin/ldev-mcp`.

## Quick Start

Start the REST API:

```bash
brew services start ldev
```

Start Traefik:

```bash
ldev up
```

Register a service before starting it:

```bash
ldev add app --port 5173
```

Start your app on port `5173`, then open:

```text
http://app.ldev.localhost:8080
```

If the service is already running and you want to adopt it intentionally:

```bash
ldev add app --port 5173 --allow-in-use
```

List registered environments:

```bash
ldev list
```

Remove a registered environment:

```bash
ldev remove app
```

Update a registered environment:

```bash
ldev update app --port 3000 --route-host app.ldev.localhost
```

## Core Concepts

### Things

A `thing` is a named local service. Each thing has:

- a DNS-safe name, such as `app`, `api`, or `docs`
- a target host, usually `127.0.0.1`
- a target port, such as `5173`
- a routed host, such as `app.ldev.localhost`

### Reservations

A reservation claims a local port for a named owner. Use reservations when you
want to coordinate port usage before a service is ready to route.

```bash
ldev reserve-port --port 5173 --owner app --purpose vite-dev-server
```

Release a manual reservation:

```bash
ldev release-port 5173
```

### Traefik

`ldev` renders Traefik static and dynamic configuration from registry state.
It does not require Docker. `ldev up` starts the local `traefik` binary,
writes a PID file, writes a log file, and verifies that Traefik is listening
before returning.

Stop Traefik:

```bash
ldev down
```

## CLI Reference

```text
ldev list
ldev add <name> --port <local-port> [--host 127.0.0.1] [--route-host name.ldev.localhost] [--allow-in-use]
ldev update <name> [--port <local-port>] [--host 127.0.0.1] [--route-host name.ldev.localhost] [--allow-in-use]
ldev remove <name>
ldev reserve-port --port <port> --owner <name> [--purpose text] [--host 127.0.0.1]
ldev release-port <port>
ldev plugins init
ldev render
ldev up
ldev down
```

## REST API

The REST API defaults to:

```text
http://127.0.0.1:3377
```

Run from source:

```bash
npm start
```

Run from Homebrew:

```bash
brew services start ldev
```

Routes:

- `GET /health`
- `POST /mcp`
- `GET /api/things`
- `GET /api/things/:name`
- `POST /api/things`
- `PATCH /api/things/:name`
- `DELETE /api/things/:name`
- `POST /api/ports/reservations`
- `DELETE /api/ports/reservations/:port`
- `POST /api/plugins/init`
- `POST /api/traefik/render`
- `POST /api/traefik/up`
- `POST /api/traefik/down`

Example:

```bash
curl -s -X POST http://127.0.0.1:3377/api/things \
  -H 'content-type: application/json' \
  -d '{"name":"app","targetPort":5173,"allowInUse":true}'
```

## MCP Server

`ldev` includes a stdio MCP server for coding agents and other automation
clients.

```bash
ldev-mcp
```

The REST API also exposes the same MCP tool surface over JSON-RPC:

```bash
curl -s -X POST http://127.0.0.1:3377/mcp \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

Tools:

- `ldev_list_things`
- `ldev_add_thing`
- `ldev_update_thing`
- `ldev_remove_thing`
- `ldev_reserve_port`
- `ldev_release_port`
- `ldev_render_traefik`
- `ldev_init_plugin_config`

Agent guidance:

- reserve or register ports before starting local servers
- prefer `ldev add <name> --port <port>` for new services
- use `ldev update <name>` when moving a service to a new port or routed host
- use `--allow-in-use` only when adopting an already-running process
- do not edit generated Traefik files directly
- use `ldev list` or `ldev_list_things` before choosing a port

## Plugins

Plugins let `ldev` run integrations after thing lifecycle changes:

- `onAdd` after a thing is registered
- `onUpdate` after a thing changes
- `onDelete` after a thing is removed

If a plugin hook fails, `ldev` rolls registry state and generated Traefik files
back to their previous state. This keeps the registry from claiming a route
that an integration failed to provision. The built-in Pi-hole plugin treats
duplicate host-record responses during `onUpdate` as recoverable: it deletes
the conflicting host record and retries the add once so local route refreshes
can repair stale DNS state.

Create default plugin configuration files:

```bash
ldev plugins init
```

Configuration defaults to:

```text
~/.local/share/ldev/plugins/config.json
~/.local/share/ldev/plugins/pihole.json
```

Enable the built-in Pi-hole plugin in `config.json`:

```json
{
  "plugins": {
    "pihole": {
      "enabled": true
    }
  }
}
```

Configure Pi-hole in `pihole.json`:

```json
{
  "baseUrl": "http://pi.hole",
  "apiVersion": "v6",
  "passwordEnv": "LDEV_PIHOLE_PASSWORD",
  "domainTemplate": "{{host}}",
  "targetIp": "127.0.0.1"
}
```

Pi-hole v6 uses session-based authentication. Generate an application password
in the Pi-hole web UI and expose it to the `ldev` service environment:

```bash
export LDEV_PIHOLE_PASSWORD=...
```

The v6 plugin authenticates with `/api/auth`, then manages local DNS host
entries with:

```text
PUT /api/config/dns/hosts/{{targetIp}}%20{{domain}}
DELETE /api/config/dns/hosts/{{targetIp}}%20{{domain}}
```

For older Pi-hole installations, set `"apiVersion": "v5"` and configure the
legacy token fields:

```json
{
  "baseUrl": "http://pi.hole",
  "apiVersion": "v5",
  "tokenEnv": "LDEV_PIHOLE_TOKEN",
  "domainTemplate": "{{host}}",
  "targetIp": "127.0.0.1"
}
```

For environments where the HTTP API shape differs, set `hostPath`,
`expectedStatus`, or `command` in `pihole.json`. A command receives these
environment variables:

```text
LDEV_PIHOLE_ACTION
LDEV_PIHOLE_DOMAIN
LDEV_PIHOLE_IP
LDEV_THING_NAME
LDEV_THING_HOST
```

## macOS Service Options

### Homebrew Services

```bash
brew services start ldev
brew services stop ldev
```

### LaunchAgent Helper

```bash
ldev-install-launch-agent
ldev-uninstall-launch-agent
```

The helper installs:

```text
~/Library/LaunchAgents/dev.ldev.api.plist
```

Logs:

```text
~/Library/Logs/ldev/stdout.log
~/Library/Logs/ldev/stderr.log
```

## Persistence

By default, state and generated runtime files live under:

```text
~/.local/share/ldev
```

Important files:

```text
~/.local/share/ldev/service.env
~/.local/share/ldev/state.json
~/.local/share/ldev/traefik/traefik.yml
~/.local/share/ldev/traefik/dynamic/ldev.yml
~/.local/share/ldev/traefik/traefik.pid
~/.local/share/ldev/traefik/traefik.log
~/.local/share/ldev/plugins/config.json
~/.local/share/ldev/plugins/pihole.json
```

State writes use a temporary file and rename flow.

### Service Environment

`ldev` loads optional service defaults from:

```text
~/.local/share/ldev/service.env
```

The file uses simple `KEY=value` lines and may also use `export KEY=value`.
Explicit process environment variables take precedence over file values. This
is the recommended place to persist service-wide settings such as:

```bash
LDEV_HOST_SUFFIX=macstudio.lcl
LDEV_TRAEFIK_HTTP_PORT=8080
```

When `LDEV_TRAEFIK_HTTP_PORT=80`, registered thing URLs are formatted as
`http://<thing>.<suffix>` without an explicit port.

Set `LDEV_ENV_FILE=/path/to/service.env` to use a different file.

## Configuration

Environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `LDEV_HOME` | `~/.local/share/ldev` | State and generated file root. |
| `LDEV_ENV_FILE` | `$LDEV_HOME/service.env` | Optional service defaults file loaded by CLI, REST API, and MCP entrypoints. |
| `LDEV_STATE` | `$LDEV_HOME/state.json` | Registry state file. |
| `LDEV_BIND_HOST` | `127.0.0.1` | REST API bind host. |
| `LDEV_API_PORT` | `3377` | REST API port. |
| `LDEV_HOST_SUFFIX` | `ldev.localhost` | Default routed host suffix. |
| `LDEV_TRAEFIK_BIN` | auto-detected | Traefik executable path. |
| `LDEV_TRAEFIK_HTTP_PORT` | `8080` | Traefik web entrypoint port. |
| `LDEV_TRAEFIK_DASHBOARD_PORT` | `8081` | Traefik dashboard/API port. |
| `LDEV_TRAEFIK_PID` | `$LDEV_HOME/traefik/traefik.pid` | Traefik PID file. |
| `LDEV_TRAEFIK_LOG` | `$LDEV_HOME/traefik/traefik.log` | Traefik log file. |
| `LDEV_PLUGIN_CONFIG` | `$LDEV_HOME/plugins/config.json` | Plugin registry configuration. |
| `LDEV_PIHOLE_CONFIG` | `$LDEV_HOME/plugins/pihole.json` | Built-in Pi-hole plugin configuration. |

## Output

`ldev` chooses output for the caller:

- interactive TTY sessions get readable tables and summaries
- non-TTY sessions get JSON
- `--json` forces JSON in any session

Examples:

```bash
ldev list
ldev --json list
ldev add app --port 5173
```

## Development

```bash
npm test
```

Live smoke test:

```bash
ldev add demo --port 5173
ldev up
curl -H 'Host: demo.ldev.localhost' http://127.0.0.1:8080/
ldev down
```

## License

MIT
