# ldev Agent Guide

## Purpose

`ldev` is a local development environment manager. Automation clients, coding
agents, and developers use it as the single source of truth for local ports and
Traefik reverse-proxy routes.

Default endpoints:

- REST API: `http://127.0.0.1:3377`
- Traefik routes: `http://<thing>.ldev.localhost:8080` by default; set `LDEV_TRAEFIK_HTTP_PORT=80` for default HTTP.
- State root: `~/.local/share/ldev`

Service-wide environment defaults may be persisted in:

```text
~/.local/share/ldev/service.env
```

Use this file for durable settings such as `LDEV_HOST_SUFFIX`; do not rely on
hand-edited Homebrew service plists for persistent ldev configuration.

## Install The REST API As A LaunchAgent

From this repository:

```bash
chmod +x bin/ldev bin/ldev-mcp bin/run-ldev-api scripts/install-launch-agent scripts/uninstall-launch-agent
scripts/install-launch-agent
```

From a Homebrew install:

```bash
ldev-install-launch-agent
```

The installer writes:

```text
~/Library/LaunchAgents/dev.ldev.api.plist
```

It runs the named wrapper:

```text
bin/run-ldev-api
```

Do not configure LaunchAgent plists to run a bare `node` executable directly.
Use the wrapper so `launchctl`, logs, and process listings identify the service
as `ldev`. The wrapper checks `LDEV_NODE_BIN`, common Homebrew paths, and then
`PATH` for Node.js so launchd does not depend on an interactive shell profile.

Check status:

```bash
launchctl print gui/$(id -u)/dev.ldev.api
curl -s http://127.0.0.1:3377/health
```

Restart:

```bash
launchctl kickstart -k gui/$(id -u)/dev.ldev.api
```

Uninstall:

```bash
scripts/uninstall-launch-agent
```

From a Homebrew install:

```bash
ldev-uninstall-launch-agent
```

Logs:

```text
~/Library/Logs/ldev/stdout.log
~/Library/Logs/ldev/stderr.log
```

## Start Traefik

`ldev` renders Traefik files from registry state and runs the local `traefik`
binary directly. Install Traefik separately or set `LDEV_TRAEFIK_BIN` to an
executable path.

Start Traefik with:

```bash
bin/ldev render
bin/ldev up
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
bin/ldev down
```

## Developer Workflow

Before starting a local dev server, reserve a port:

```bash
bin/ldev reserve-port --port 5173 --owner macro360 --purpose vite-dev-server
```

Then start your dev server on that port.

If a service is already running and you want `ldev` to adopt it intentionally:

```bash
bin/ldev add macro360 --port 5173 --allow-in-use
```

For the safer default path, register the thing before starting the service:

```bash
bin/ldev add macro360 --port 5173
```

Open it through Traefik:

```text
http://macro360.ldev.localhost:8080 by default, or http://macro360.ldev.localhost when `LDEV_TRAEFIK_HTTP_PORT=80`
```

Update a thing when its local port, target host, or routed host changes:

```bash
bin/ldev update macro360 --port 3000 --route-host macro360.ldev.localhost
```

List registered things:

```bash
bin/ldev list
```

Remove a thing and release its owned port reservation:

```bash
bin/ldev remove macro360
```

Release a manual reservation:

```bash
bin/ldev release-port 5173
```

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

Initialize plugin config:

```bash
bin/ldev plugins init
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
- Prefer `ldev add <name> --port <port>` before starting a new service.
- Use `ldev update <name>` when moving a service to a new port or routed host.
- Use `--allow-in-use` only when adopting a service that is already running.
- Keep thing names lowercase DNS labels, such as `macro360`, `mcs`, or
  `agent-demo`.
- Do not edit generated Traefik files directly. Change registry state through
  the CLI, REST API, or MCP tools, then render again.
