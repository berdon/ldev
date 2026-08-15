# ldev Agent Guide

## Purpose

`ldev` is a local development environment manager. Automation clients, coding
agents, and developers use it as the single source of truth for local ports and
Traefik reverse-proxy routes.

Default endpoints:

- REST API: `http://127.0.0.1:3377`
- Traefik routes: `http://<thing>.ldev.localhost:8080` and `https://<thing>.ldev.localhost` by default; set `LDEV_TRAEFIK_HTTP_PORT=80` for default HTTP or `LDEV_TRAEFIK_HTTPS_PORT` for a non-default HTTPS port.
- State root: `~/.local/share/ldev`

Service-wide environment defaults may be persisted in:

```text
~/.local/share/ldev/service.env
```

Use this file for durable settings such as `LDEV_HOST_SUFFIX`; do not rely on
hand-edited Homebrew service plists for persistent ldev configuration.

## Install The REST API As A LaunchDaemon

From this repository:

```bash
chmod +x bin/ldev bin/ldev-mcp bin/run-ldev-api scripts/install-launch-agent scripts/uninstall-launch-agent
sudo scripts/install-launch-agent
```

From a Homebrew install:

```bash
sudo ldev-install-launch-agent
```

The installer writes `/Library/LaunchDaemons` and requires administrator
privileges. Agents should launch it through the macOS authorization dialog
instead of attempting a blind non-interactive sudo prompt. Use the full
installed helper path because AppleScript does not inherit the interactive
shell PATH:

```bash
osascript -e 'do shell script "/opt/homebrew/bin/ldev-install-launch-agent" with administrator privileges'
```

The installer writes:

```text
/Library/LaunchDaemons/dev.ldev.api.plist
```

It runs the named wrapper:

```text
bin/run-ldev-api
```

Do not configure launchd plists to run a bare `node` executable directly.
Use the wrapper so `launchctl`, logs, and process listings identify the service
as `ldev`. The wrapper checks `LDEV_NODE_BIN`, common Homebrew paths, and then
`PATH` for Node.js so launchd does not depend on an interactive shell profile.
The installer also creates `$LDEV_HOME/plugins/config.json` when missing. New
installs default to the DNS `hosts` provider. The installer unloads and removes
the old user LaunchAgent at `~/Library/LaunchAgents/dev.ldev.api.plist` during
migration.

Check status:

```bash
sudo launchctl print system/dev.ldev.api
curl -s http://127.0.0.1:3377/health
```

Restart:

```bash
sudo launchctl kickstart -k system/dev.ldev.api
```

Uninstall:

```bash
sudo scripts/uninstall-launch-agent
```

From a Homebrew install:

```bash
sudo ldev-uninstall-launch-agent
```

Logs:

```text
~/Library/Logs/ldev/stdout.log
~/Library/Logs/ldev/stderr.log
```

## Start Traefik

`ldev` renders Traefik files from registry state and runs the local `traefik`
binary directly. Install Traefik separately or set `LDEV_TRAEFIK_BIN` to an
executable path. `ldev traefik render`, `ldev traefik up`, and the LaunchDaemon installer
ensure a self-signed wildcard certificate exists under
`$LDEV_HOME/traefik/certs/`; existing cert/key files are preserved. On macOS,
ldev adds the generated certificate to the login keychain as a trusted SSL root
unless `LDEV_TRUST_CERT=0` is set. Use `LDEV_TRUST_KEYCHAIN` to override the
target keychain. HTTPS routes force ALPN to `http/1.1` so WebSocket upgrade
traffic is not negotiated onto HTTP/2.

## DNS Providers

DNS lifecycle updates are implemented through `plugins.dns.provider`. The
default provider is `hosts`, which manages a bounded ldev block in `/etc/hosts`.
The LaunchDaemon runs as root, so the default `hosts` provider can write
`/etc/hosts` when lifecycle changes go through the running daemon. Direct
non-root CLI state edits still cannot write `/etc/hosts`; prefer the daemon/API
path for privileged DNS updates or switch to provider `pihole` for network DNS.
Only one DNS provider is active at a time. The older top-level `pihole` plugin
remains supported as a compatibility alias when `plugins.dns` is absent, but new
config should use `plugins.dns.provider = "pihole"`.

Start Traefik with:

```bash
bin/ldev traefik render
bin/ldev traefik up
```

Generated files default to:

```text
~/.local/share/ldev/traefik/traefik.yml
~/.local/share/ldev/traefik/dynamic/ldev.yml
~/.local/share/ldev/traefik/traefik.pid
~/.local/share/ldev/traefik/traefik.log
```

Stop Traefik:

```bash
bin/ldev traefik down
```

## Developer Workflow

Before starting a local dev server, reserve a port:

```bash
bin/ldev port reserve --port 5173 --owner macro360 --purpose vite-dev-server
```

Then start your dev server on that port.

If a service is already running and you want `ldev` to adopt it intentionally:

```bash
bin/ldev thing add macro360 --port 5173 --allow-in-use
```

For the safer default path, register the thing before starting the service:

```bash
bin/ldev thing add macro360 --port 5173
```

Open it through Traefik:

```text
http://macro360.ldev.localhost:8080 by default, or http://macro360.ldev.localhost when `LDEV_TRAEFIK_HTTP_PORT=80`
https://macro360.ldev.localhost by default, or https://macro360.ldev.localhost:<port> when `LDEV_TRAEFIK_HTTPS_PORT` is not 443
```

Update a thing when its local port, target host, or routed host changes:

```bash
bin/ldev thing update macro360 --port 3000 --route-host macro360.ldev.localhost
```

List registered things:

```bash
bin/ldev thing list
```

Remove a thing and release its owned port reservation:

```bash
bin/ldev thing remove macro360
```

Release a manual reservation:

```bash
bin/ldev port release 5173
```

## Resource Pools

Use resource pools for finite shared development resources that are not ports,
such as phone numbers, devices, test accounts, or hardware slots. Types can be
defined by plugins or statically in `$LDEV_HOME/plugins/config.json` under
`resources`. Agents should lease before use and return when done:

```bash
bin/ldev resource request vonage-number --mode draw --request-key agent-a:sms-test --owner agent-a --purpose sms-test
bin/ldev resource request vonage-number --mode specific --id +15551230002 --owner agent-b
bin/ldev resource list --type vonage-number
bin/ldev resource return --lease 'vonage-number:+15551230001:...'
```

Use `--mode draw` for a pool/bag allocation where any available item works.
Use `--mode specific --id <resource-id>` when the task requires a known item.
`--owner` is required and must be a stable caller id. Agents should use their
agent id when one exists; otherwise generate a local id, store it in the
agent's own workspace/state, and reuse it for every resource request. Resource
requests and returns are idempotent. Use a stable `--request-key` for retryable
draw requests, and use different keys only when the same owner intentionally
needs multiple resources from the same pool.
Runtime resource leases are stored in SQLite at `$LDEV_HOME/state.sqlite`
(`LDEV_DB` overrides the path). The first resource operation migrates active
legacy JSON leases into SQLite. Resource mutations use SQLite transactions and
active-lease uniqueness constraints, so concurrent agents should call `ldev`
normally instead of adding an external lock file.

## REST API

Use the REST API when another tool needs HTTP control.

```bash
curl -s http://127.0.0.1:3377/api/things
curl -s -X POST http://127.0.0.1:3377/api/things \
  -H 'content-type: application/json' \
  -d '{"name":"demo","targetPort":5173,"allowInUse":true}'
```

Important routes:

- `GET /health`
- `POST /mcp`
- `GET /api/things`
- `POST /api/things`
- `PATCH /api/things/:name`
- `DELETE /api/things/:name`
- `POST /api/ports/reservations`
- `DELETE /api/ports/reservations/:port`
- `POST /api/plugins/init`
- `POST /api/traefik/render`
- `POST /api/traefik/up`
- `POST /api/traefik/down`

## MCP Server

Use the stdio MCP server for agent-native tool access:

```bash
bin/ldev-mcp
```

The REST API also exposes MCP JSON-RPC at:

```text
http://127.0.0.1:3377/mcp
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

## CLI Output

Interactive TTY sessions print readable summaries. Non-TTY sessions print JSON.
Use `--json` when an agent needs JSON from an interactive shell.

## Plugins

`ldev` supports lifecycle plugins for thing changes:

- `onAdd`
- `onUpdate`
- `onDelete`

Plugins can also expose finite shared resource pools through a `resourceTypes`
array with optional `requestPolicy` and `defaultMode` fields. Static pools can
be configured under top-level `resources` in `$LDEV_HOME/plugins/config.json`.

Initialize plugin config:

```bash
bin/ldev plugin init
```

Default config files:

```text
~/.local/share/ldev/plugins/config.json
~/.local/share/ldev/plugins/pihole.json
```

The built-in `pihole` plugin can add, update, and delete Pi-hole v6 local DNS
host records for registered things. Enable it in `config.json`:

```json
{
  "plugins": {
    "pihole": {
      "enabled": true
    }
  }
}
```

Configure Pi-hole connection details in `pihole.json`. Store the Pi-hole v6
application password in an environment variable or command output, not directly
in the config file:

```json
{
  "baseUrl": "http://pi.hole",
  "apiVersion": "v6",
  "passwordEnv": "LDEV_PIHOLE_PASSWORD",
  "domainTemplate": "{{host}}",
  "targetIp": "127.0.0.1"
}
```

The plugin authenticates with `/api/auth`, then writes DNS host records through
`PUT`/`DELETE /api/config/dns/hosts/{ip domain}`. Set `"apiVersion": "v5"` only
for legacy Pi-hole installations that still use the old custom DNS query API.

If a plugin hook fails, `ldev` rolls back registry state and Traefik config.

## Rules For Automation Clients

- Use `ldev` before hosting a local web app, API, MCP server, or dashboard.
- Do not claim a port only in notes; reserve it through `ldev`.
- Prefer `ldev thing add <name> --port <port>` before starting a new service.
- Use `ldev thing update <name>` when moving a service to a new port or routed host.
- Use `ldev resource request <type> --mode draw --request-key <stable-key> --owner <agent-id>` before consuming any available finite shared resource.
- Use `ldev resource request <type> --mode specific --id <resource-id> --owner <agent-id>` before consuming a known finite shared resource.
- Generate and store a local owner id when no agent id is available, then reuse it for all resource requests.
- Use `--allow-in-use` only when adopting a service that is already running.
- Keep thing names lowercase DNS labels, such as `macro360`, `mcs`, or
  `agent-demo`.
- Do not edit generated Traefik files directly. Change registry state through
  the CLI, REST API, or MCP tools, then render again.
