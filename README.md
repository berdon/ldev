# ldev

`ldev` is a local development environment manager for developers, coding
agents, and automation systems. It gives every local service one registry, one
port-reservation workflow, and one Traefik-backed URL scheme.

Use it when you want local web apps, APIs, dashboards, MCP servers, or agent
workspaces to be discoverable without guessing which process owns which port.

```text
http://<thing>.ldev.localhost:8080
https://<thing>.ldev.localhost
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
- **Local HTTPS**: generate an idempotent self-signed wildcard certificate and
  route the same things on port 443, trusting the certificate in the macOS
  login keychain when possible.
- **No containers required**: `ldev traefik up` runs the local `traefik` binary
  directly.
- **Automation friendly**: use the REST API or MCP tools from coding agents.
- **Human friendly CLI**: TTY sessions print readable summaries; scripts and
  pipes get JSON, and `--json` forces JSON.
- **Plugin hooks**: run integrations when environments are added, updated, or
  deleted.
- **Pi-hole DNS integration**: optionally create and remove local DNS entries
  for registered environments.
- **DNS providers**: use the local hosts-file provider by default, or switch to
  the Pi-hole provider for LAN-wide DNS.
- **macOS service support**: run the REST API with Homebrew services or the
  bundled LaunchDaemon helper.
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
ldev traefik up
```

Register a service before starting it:

```bash
ldev thing add app --port 5173
```

Start your app on port `5173`, then open:

```text
http://app.ldev.localhost:8080
https://app.ldev.localhost
```

If the service is already running and you want to adopt it intentionally:

```bash
ldev thing add app --port 5173 --allow-in-use
```

List registered environments:

```bash
ldev thing list
```

Remove a registered environment:

```bash
ldev thing remove app
```

Update a registered environment:

```bash
ldev thing update app --port 3000 --route-host app.ldev.localhost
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
ldev port reserve --port 5173 --owner app --purpose vite-dev-server
```

Release a manual reservation:

```bash
ldev port release 5173
```

### Resource Pools

Resource pools coordinate finite local development resources that are not
ports, such as phone numbers, test accounts, attached devices, or hardware
slots. Resource types can come from plugin-provided definitions or from static
config in `$LDEV_HOME/plugins/config.json`:

```json
{
  "resources": {
    "vonage-number": {
      "description": "Shared Vonage SMS test numbers",
      "requestPolicy": {
        "modes": ["draw", "specific"],
        "drawStrategy": "first-available"
      },
      "defaultMode": "draw",
      "items": [
        "+15551230001",
        "+15551230002"
      ]
    }
  }
}
```

Agents request and return leases through ldev:

```bash
ldev resource request vonage-number --mode draw --request-key agent-a:sms-test --owner agent-a --purpose sms-test
ldev resource request vonage-number --mode specific --id +15551230002 --owner agent-b
ldev resource list --type vonage-number
ldev resource return --lease 'vonage-number:+15551230001:...'
```

Draw requests choose an available item from the pool/bag according to the
resource type's draw strategy. Specific requests require `--id` and claim only
that named item. While a resource is leased, another caller cannot lease that
same item. `--owner` is required and must identify the caller consistently:
agents should use their agent id, or generate a local id once, store it in their
own workspace/state, and reuse it for every `ldev` resource request. Resource
requests and returns are idempotent so automation can retry after interrupted
runs. Draw requests reuse the same lease for the same type, owner, and purpose
by default; pass distinct `--request-key` values when the same owner
intentionally needs multiple resources from the same pool.
Runtime resource leases are stored in SQLite at `$LDEV_HOME/state.sqlite`
(`LDEV_DB` overrides the path). On first access, active leases from the legacy
`$LDEV_HOME/state.json` file are migrated into SQLite if that file exists.
Requests run inside SQLite
`BEGIN IMMEDIATE` transactions with uniqueness constraints on active resources
and active request keys, so concurrent agents serialize through the database
instead of racing a flat file.

### Traefik

`ldev` renders Traefik static and dynamic configuration from registry state.
It does not require Docker. `ldev traefik render`, `ldev traefik up`, and the LaunchDaemon
installer ensure a local self-signed certificate exists under
`$LDEV_HOME/traefik/certs/` unless `LDEV_TRAEFIK_CERT` and `LDEV_TRAEFIK_KEY`
override the paths. HTTPS listens on `LDEV_TRAEFIK_HTTPS_PORT`, default `443`.
On macOS, ldev also adds the generated certificate to the login keychain as a
trusted SSL root so system browsers trust local ldev routes. Set
`LDEV_TRUST_CERT=0` to skip this, or `LDEV_TRUST_KEYCHAIN` to target a specific
keychain. The TLS route uses ALPN `http/1.1` only so WebSocket upgrade flows
are not negotiated onto HTTP/2.

`ldev traefik up` starts the local `traefik` binary, writes a PID file, writes a log
file, and verifies that Traefik is listening before returning.

Stop Traefik:

```bash
ldev traefik down
```

### DNS

`ldev plugin init` and the LaunchDaemon installer create default plugin config
under `$LDEV_HOME/plugins/`. The default DNS provider is `hosts`, which manages
registered routes inside a bounded `# ldev managed hosts` block in `/etc/hosts`.
Because the LaunchDaemon runs as root, the default provider can update
`/etc/hosts` when lifecycle changes go through the daemon/API. Direct non-root
CLI state edits still cannot write `/etc/hosts`; use the daemon/API path, a
writable test hosts path, or Pi-hole for DNS updates.

Switch to Pi-hole for LAN-wide DNS by changing the DNS plugin provider:

```json
{
  "plugins": {
    "dns": {
      "enabled": true,
      "provider": "pihole",
      "pihole": {
        "apiVersion": "v6",
        "baseUrl": "http://pihole.local",
        "passwordCommand": "..."
      }
    }
  }
}
```

Only one DNS provider is active at a time. The older top-level `pihole` plugin
name remains supported as a compatibility alias when `plugins.dns` is absent,
but new installs should use `plugins.dns.provider`.

## CLI Reference

```text
ldev install
ldev thing list
ldev thing add <name> --port <local-port> [--host 127.0.0.1] [--route-host name.ldev.localhost] [--allow-in-use]
ldev thing update <name> [--port <local-port>] [--host 127.0.0.1] [--route-host name.ldev.localhost] [--allow-in-use]
ldev thing remove <name>
ldev port reserve --port <port> --owner <name> [--purpose text] [--host 127.0.0.1]
ldev port release <port>
ldev resource types
ldev resource list [--type <type>]
ldev resource request <type> --owner <owner> [--mode draw|specific] [--id <resource-id>] [--request-key key] [--purpose text]
ldev resource return --lease <lease-id>
ldev resource return --type <type> --id <resource-id>
ldev plugin init
ldev traefik render
ldev traefik up
ldev traefik down
```

The old flat command names such as `ldev add`, `ldev list`, `ldev up`, and
`ldev reserve-port` remain as compatibility aliases.

For resource requests, `--owner` must be a stable caller id. Agents should pass
their agent id when one exists; otherwise they should generate a local id, store
it in their own state, and reuse it so retries, returns, and audits keep mapping
to the same caller.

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
- `GET /api/resources/types`
- `GET /api/resources?type=<type>`
- `POST /api/resources/leases`
- `DELETE /api/resources/leases/:leaseId`
- `POST /api/resources/return`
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
- `ldev_list_resource_types`
- `ldev_list_resources`
- `ldev_request_resource`
- `ldev_return_resource`
- `ldev_render_traefik`
- `ldev_init_plugin_config`

Agent guidance:

- reserve or register ports before starting local servers
- prefer `ldev thing add <name> --port <port>` for new services
- use `ldev thing update <name>` when moving a service to a new port or routed host
- use `ldev resource request <type> --mode draw --request-key <stable-key> --owner <agent-id>` before consuming a shared finite resource
- use `ldev resource request <type> --mode specific --id <resource-id> --owner <agent-id>` when a task needs a known resource
- generate and store a local owner id when no agent id is available, then reuse it for all resource requests
- use `--allow-in-use` only when adopting an already-running process
- do not edit generated Traefik files directly
- use `ldev thing list` or `ldev_list_things` before choosing a port

## Plugins

Plugins let `ldev` run integrations after thing lifecycle changes:

- `onAdd` after a thing is registered
- `onUpdate` after a thing changes
- `onDelete` after a thing is removed

Plugins may also expose generic resource pools by returning a `resourceTypes`
array. Each resource type has a `type`, optional `description`, optional
`requestPolicy`, optional `defaultMode`, and finite `items` list. Static pools
can also be configured under top-level `resources` in
`$LDEV_HOME/plugins/config.json`. `requestPolicy.modes` can restrict callers to
`draw`, `specific`, or both; `requestPolicy.drawStrategy` supports
`first-available` and `random`.

If a plugin hook fails, `ldev` rolls registry state and generated Traefik files
back to their previous state. This keeps the registry from claiming a route
that an integration failed to provision. The built-in Pi-hole plugin treats
duplicate host-record responses during `onUpdate` as recoverable: it deletes
the conflicting host record and retries the add once so local route refreshes
can repair stale DNS state.

Create default plugin configuration files:

```bash
ldev plugin init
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

### LaunchDaemon Helper

```bash
sudo ldev-install-launch-agent
sudo ldev-uninstall-launch-agent
```

The helper writes `/Library/LaunchDaemons`, so installation requires
administrator privileges. Agents should not attempt a blind non-interactive
sudo prompt. Use the macOS authorization dialog through AppleScript, with the
full installed helper path because AppleScript does not inherit your
interactive shell PATH:

```bash
osascript -e 'do shell script "/opt/homebrew/bin/ldev-install-launch-agent" with administrator privileges'
```

The helper installs:

```text
/Library/LaunchDaemons/dev.ldev.api.plist
```

Install unloads and removes the old user LaunchAgent at
`~/Library/LaunchAgents/dev.ldev.api.plist` if it exists.

Logs:

```text
/Library/Logs/ldev/stdout.log
/Library/Logs/ldev/stderr.log
```

## Persistence

By default, state and generated runtime files live under:

```text
~/.local/share/ldev
```

Important files:

```text
~/.local/share/ldev/service.env
~/.local/share/ldev/state.sqlite
~/.local/share/ldev/traefik/traefik.yml
~/.local/share/ldev/traefik/dynamic/ldev.yml
~/.local/share/ldev/traefik/traefik.pid
~/.local/share/ldev/traefik/traefik.log
~/.local/share/ldev/plugins/config.json
~/.local/share/ldev/plugins/pihole.json
```

Runtime registry state is stored in SQLite. If an older
`~/.local/share/ldev/state.json` exists, ldev imports its active records into
SQLite on first access and does not write new runtime state back to that file.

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
| `LDEV_DB` | `$LDEV_HOME/state.sqlite` | SQLite database for runtime registry state. |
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
ldev thing list
ldev --json thing list
ldev thing add app --port 5173
```

## Development

```bash
npm test
```

Live smoke test:

```bash
ldev thing add demo --port 5173
ldev traefik up
curl -H 'Host: demo.ldev.localhost' http://127.0.0.1:8080/
ldev traefik down
```

## License

MIT
