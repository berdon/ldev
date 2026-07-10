# ldev Implementation Plan

## 1. Foundation

Deliver a local state registry for things and port reservations.

First tests:

- Adding a thing records its route and reserves its target port.
- Duplicate target registrations are rejected.
- Manual reservations reject duplicate reservations.

Exit criteria:

- Registry state is persisted atomically.
- Ports are validated and checked against the local OS by default.
- Existing running services can be adopted intentionally with `allowInUse`.

## 2. Traefik Rendering

Generate static Traefik config, dynamic route config, and runtime PID/log
metadata for a directly managed Traefik process.

First tests:

- A registered thing renders a host router and load-balancer service.
- Removing a thing removes the generated route and releases its reservation.

Exit criteria:

- Traefik files are generated from registry state only.
- Generated files are safe to recreate at any time.

## 3. Control Surfaces

Expose the same behavior through CLI, REST, and MCP stdio tools.

First tests:

- CLI help and JSON output remain stable.
- REST routes return predictable envelopes.
- MCP `tools/list` and `tools/call` return valid JSON-RPC responses.

Exit criteria:

- Automation clients can reserve ports and register things without directly
  editing state.
- Humans can inspect and operate the registry from the terminal.

## 4. Runtime Packaging

Install optional wrappers and service definitions for the API and Traefik.

First tests:

- Launch wrapper starts the API without relying on global executable names.
- Traefik smoke test proxies to a disposable local HTTP server.

Exit criteria:

- `ldev` can be made a persistent local service.
- Startup docs include generated file paths and troubleshooting steps.
