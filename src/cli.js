"use strict";

const childProcess = require("node:child_process");
const path = require("node:path");
const { createManager } = require("./manager");
const { loadServiceEnv, resolveConfig } = require("./config");

async function main(argv) {
  loadServiceEnv();
  const manager = createManager(resolveConfig());
  const global = parseGlobalOptions(argv);
  const [command, ...args] = global.args;
  const output = createOutput({ json: global.json });
  if (!command || command === "help" || command === "--help" || command === "-h") {
    printHelp();
    return;
  }
  if (command === "install") {
    output.write(runInstaller(), "install");
    return;
  }
  if (command === "thing" && args[0] === "list" || command === "list") {
    output.write({ things: manager.listThings() }, "list");
    return;
  }
  if (command === "thing" && args[0] === "add" || command === "add") {
    const localArgs = command === "thing" ? args.slice(1) : args;
    const name = localArgs.shift();
    const options = parseOptions(localArgs);
    output.write({
      thing: await manager.addThing({
        name,
        targetPort: options.port,
        targetHost: options.host,
        host: options.routeHost,
        allowInUse: Boolean(options.allowInUse)
      })
    });
    return;
  }
  if (command === "thing" && args[0] === "update" || command === "update") {
    const localArgs = command === "thing" ? args.slice(1) : args;
    const name = localArgs.shift();
    const options = parseOptions(localArgs);
    output.write({
      thing: await manager.updateThing(name, {
        targetPort: options.port,
        targetHost: options.host,
        host: options.routeHost,
        allowInUse: options.allowInUse
      })
    });
    return;
  }
  if (command === "thing" && ["remove", "delete"].includes(args[0]) || command === "remove") {
    const localArgs = command === "thing" ? args.slice(1) : args;
    output.write({ thing: await manager.removeThing(localArgs[0]) }, "remove");
    return;
  }
  if (command === "port" && args[0] === "reserve" || command === "reserve-port") {
    const localArgs = command === "port" ? args.slice(1) : args;
    const options = parseOptions(localArgs);
    output.write({
      reservation: await manager.reservePort({
        port: options.port,
        owner: options.owner,
        purpose: options.purpose,
        host: options.host
      })
    });
    return;
  }
  if (command === "port" && args[0] === "release" || command === "release-port") {
    const localArgs = command === "port" ? args.slice(1) : args;
    output.write({ reservation: manager.releasePort(localArgs[0]) }, "release-port");
    return;
  }
  if ((command === "plugins" || command === "plugin") && args[0] === "init") {
    output.write(manager.initPluginConfig(), "plugins-init");
    return;
  }
  if (command === "traefik" && args[0] === "render" || command === "render") {
    output.write(manager.render(), "render");
    return;
  }
  if (command === "traefik" && args[0] === "up" || command === "up") {
    output.write(manager.traefikUp(), "up");
    return;
  }
  if (command === "traefik" && args[0] === "down" || command === "down") {
    output.write(manager.traefikDown(), "down");
    return;
  }
  if (command === "resource") {
    await handleResourceCommand(manager, args, output);
    return;
  }
  throw new Error(`Unknown command: ${command}`);
}

function runInstaller() {
  const scriptPath = path.join(__dirname, "..", "scripts", "install-launch-agent");
  const result = process.platform === "darwin" && typeof process.getuid === "function" && process.getuid() !== 0
    ? childProcess.spawnSync("osascript", [
      "-e",
      `do shell script ${JSON.stringify(shellQuote(scriptPath))} with administrator privileges`
    ], { encoding: "utf8" })
    : childProcess.spawnSync(scriptPath, { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || `installer exited ${result.status}`);
  }
  return {
    status: "installed",
    stdout: result.stdout.trim()
  };
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, "'\\''")}'`;
}

async function handleResourceCommand(manager, args, output) {
  const [subcommand, ...rest] = args;
  if (subcommand === "types") {
    output.write({ resourceTypes: manager.listResourceTypes() }, "resource-types");
    return;
  }
  if (subcommand === "list") {
    const options = parseOptions(rest);
    output.write({ resources: manager.listResources({ type: options.type }) }, "resource-list");
    return;
  }
  if (subcommand === "request") {
    const type = rest.shift();
    const options = parseOptions(rest);
    output.write({
      resourceLease: manager.requestResource({
        type,
        id: options.id,
        mode: options.mode,
        requestKey: options.requestKey,
        owner: options.owner,
        purpose: options.purpose
      })
    }, "resource-request");
    return;
  }
  if (subcommand === "return") {
    const options = parseOptions(rest);
    output.write({
      resourceLease: manager.returnResource({
        leaseId: options.lease,
        type: options.type,
        id: options.id
      })
    }, "resource-return");
    return;
  }
  throw new Error("Expected resource subcommand: types, list, request, or return");
}

function parseGlobalOptions(argv) {
  const args = [];
  let json = false;
  for (const arg of argv) {
    if (arg === "--json") {
      json = true;
    } else {
      args.push(arg);
    }
  }
  return { args, json };
}

function parseOptions(args) {
  const options = {};
  for (let index = 0; index < args.length; index += 1) {
    const key = args[index];
    const value = args[index + 1];
    if (!key.startsWith("--")) {
      throw new Error(`Unexpected argument: ${key}`);
    }
    if (key === "--allow-in-use") {
      options.allowInUse = true;
      continue;
    }
    if (value === undefined || value.startsWith("--")) {
      throw new Error(`Missing value for ${key}`);
    }
    index += 1;
    const name = key.slice(2).replace(/-([a-z])/g, (_, char) => char.toUpperCase());
    options[name] = value;
  }
  return options;
}

function printHelp() {
  console.log(helpText());
}

function helpText() {
  return `ldev - local dev environment manager

Usage:
  ldev [--json] <command> [options]

Commands:
  install
      Install or migrate the macOS LaunchDaemon service.

  thing list
      List registered local development things.

  thing add <name> --port <local-port> [--host 127.0.0.1] [--route-host <fqdn>] [--allow-in-use]
      Register a reverse-proxied local service and reserve its target port.

  thing update <name> [--port <local-port>] [--host 127.0.0.1] [--route-host <fqdn>] [--allow-in-use]
      Update a registered service and run update hooks.

  thing remove <name>
      Remove a registered service and release its owned target-port reservation.

  port reserve --port <port> --owner <name> [--purpose text] [--host 127.0.0.1]
      Reserve a port before a local server is ready to route.

  port release <port>
      Release a manual port reservation.

  resource types
      List configured generic resource pools.

  resource list [--type <type>]
      List resource pool items and active leases.

  resource request <type> --owner <owner> [--mode draw|specific] [--id <resource-id>] [--request-key key] [--purpose text]
      Lease a resource by drawing from a pool/bag or by requesting a specific id.
      --owner is required and must be a stable caller id, such as an agent id.
      Agents without a platform id should generate one locally, store it, and reuse it.

  resource return --lease <lease-id>
  resource return --type <type> --id <resource-id>
      Return a leased resource.

  plugin init
      Create default plugin, DNS, and resource configuration files.

  traefik render
      Regenerate Traefik static and dynamic configuration files.

  traefik up
      Render config and start the local Traefik process.

  traefik down
      Stop the local Traefik process.

Compatibility aliases:
  list, add, update, remove, reserve-port, release-port, plugins init, render, up, down

Output:
  TTY sessions print readable summaries.
  Non-TTY sessions print JSON.
  --json forces JSON output.

Environment:
  LDEV_HOME                      State/config root, defaults to ~/.local/share/ldev
  LDEV_ENV_FILE                  Optional service defaults file, defaults to $LDEV_HOME/service.env
  LDEV_DB                        SQLite state DB, defaults to $LDEV_HOME/state.sqlite
  LDEV_HOST_SUFFIX               Default routing suffix, defaults to ldev.localhost
  LDEV_API_PORT                  REST API port, defaults to 3377
  LDEV_TRAEFIK_HTTP_PORT         Traefik HTTP entrypoint, defaults to 8080
  LDEV_TRAEFIK_HTTPS_PORT        Traefik HTTPS entrypoint, defaults to 443
  LDEV_TRAEFIK_CERT              Self-signed certificate path, defaults under $LDEV_HOME
  LDEV_TRAEFIK_KEY               Self-signed private key path, defaults under $LDEV_HOME
  LDEV_TRUST_CERT                Set to 0 to skip macOS trust-store install
  LDEV_TRUST_KEYCHAIN            macOS keychain path, defaults to login or System by uid
  LDEV_TRAEFIK_DASHBOARD_PORT    Traefik dashboard published port, defaults to 8081

macOS service install:
  ldev-install-launch-agent installs a root LaunchDaemon and requires sudo.
  Agents should request authorization with AppleScript and a full installer path:
    osascript -e 'do shell script "/opt/homebrew/bin/ldev-install-launch-agent" with administrator privileges'

Examples:
  ldev thing add app --port 5173
  ldev port reserve --port 3000 --owner docs --purpose vite-dev-server
  ldev resource request vonage-number --mode draw --request-key agent-a:sms-test --owner agent-a --purpose sms-test
  ldev --json thing list`;
}

function createOutput({ json = false, stream = process.stdout } = {}) {
  return {
    write(value, command) {
      const text = json || !stream.isTTY ? formatJson(value) : formatPretty(value, command);
      stream.write(`${text}\n`);
    }
  };
}

function formatJson(value) {
  return JSON.stringify(value, null, 2);
}

function formatPretty(value, command) {
  if (command === "list") {
    return formatThingList(value.things || []);
  }
  if (value.thing) {
    return formatThing(value.thing, command);
  }
  if (value.reservation) {
    return formatReservation(value.reservation, command);
  }
  if (value.resourceTypes) {
    return formatResourceTypes(value.resourceTypes);
  }
  if (value.resources) {
    return formatResources(value.resources);
  }
  if (value.resourceLease) {
    return formatResourceLease(value.resourceLease, command);
  }
  if (command === "render") {
    return [
      "Rendered Traefik configuration",
      `  Static:  ${value.traefikStaticPath}`,
      `  Dynamic: ${value.traefikDynamicPath}`,
      `  PID:     ${value.pidPath}`,
      `  Log:     ${value.logPath}`
    ].join("\n");
  }
  if (command === "up" || command === "down") {
    return formatRuntimeStatus(value);
  }
  if (command === "install") {
    return value.stdout || `ldev ${value.status}`;
  }
  if (command === "plugins-init") {
    return [
      "Plugin configuration ready",
      `  Plugin config: ${value.pluginConfig.path} (${value.pluginConfig.created ? "created" : "existing"})`,
      `  Pi-hole config: ${value.piholeConfig.path} (${value.piholeConfig.created ? "created" : "existing"})`
    ].join("\n");
  }
  return formatJson(value);
}

function formatResourceTypes(resourceTypes) {
  if (resourceTypes.length === 0) {
    return "No ldev resource types configured.";
  }
  return formatTable(resourceTypes.map((type) => ({
    type: type.type,
    modes: Array.isArray(type.modes) ? type.modes.join(",") : "",
    available: type.available,
    leased: type.leased,
    total: type.total
  })), [
    ["Type", "type"],
    ["Modes", "modes"],
    ["Available", "available"],
    ["Leased", "leased"],
    ["Total", "total"]
  ]);
}

function formatResources(resources) {
  if (resources.length === 0) {
    return "No ldev resources found.";
  }
  return formatTable(resources.map((resource) => ({
    type: resource.type,
    id: resource.id,
    status: resource.lease ? `leased:${resource.lease.owner}` : "available"
  })), [
    ["Type", "type"],
    ["ID", "id"],
    ["Status", "status"]
  ]);
}

function formatResourceLease(lease, command) {
  const verb = command === "resource-return" ? "Returned" : "Leased";
  return [
    `${verb} ${lease.type}/${lease.resourceId}`,
    `  Lease:   ${lease.id}`,
    `  Mode:    ${lease.requestMode || "specific"}`,
    `  Key:     ${lease.requestKey || ""}`,
    `  Owner:   ${lease.owner}`,
    `  Value:   ${lease.value}`,
    `  Purpose: ${lease.purpose || ""}`
  ].join("\n");
}

function formatThingList(things) {
  if (things.length === 0) {
    return "No ldev things registered.";
  }
  const rows = things.map((thing) => ({
    name: thing.name,
    route: thing.url,
    target: `${thing.targetHost}:${thing.targetPort}`
  }));
  return formatTable(rows, [
    ["Name", "name"],
    ["Route", "route"],
    ["Target", "target"]
  ]);
}

function formatThing(thing, command) {
  const verb = command === "remove" ? "Removed" : command === "update" ? "Updated" : "Added";
  return [
    `${verb} ${thing.name}`,
    `  Route:  ${thing.url}`,
    `  Host:   ${thing.host}`,
    `  Target: ${thing.targetHost}:${thing.targetPort}`
  ].join("\n");
}

function formatReservation(reservation, command) {
  const verb = command === "release-port" ? "Released" : "Reserved";
  return [
    `${verb} port ${reservation.port}`,
    `  Owner:   ${reservation.owner}`,
    `  Host:    ${reservation.host}`,
    `  Purpose: ${reservation.purpose || "manual"}`
  ].join("\n");
}

function formatRuntimeStatus(value) {
  const lines = [`Traefik ${value.status}`];
  if (value.pid) {
    lines.push(`  PID: ${value.pid}`);
  }
  if (value.pidPath) {
    lines.push(`  PID file: ${value.pidPath}`);
  }
  if (value.logPath) {
    lines.push(`  Log: ${value.logPath}`);
  }
  return lines.join("\n");
}

function formatTable(rows, columns) {
  const widths = columns.map(([label, key]) =>
    Math.max(label.length, ...rows.map((row) => String(row[key] || "").length))
  );
  const renderRow = (row) =>
    columns.map(([_label, key], index) => String(row[key] || "").padEnd(widths[index])).join("  ");
  const header = columns.map(([label], index) => label.padEnd(widths[index])).join("  ");
  const divider = widths.map((width) => "-".repeat(width)).join("  ");
  return [header, divider, ...rows.map(renderRow)].join("\n");
}

module.exports = {
  createOutput,
  formatPretty,
  helpText,
  main,
  parseGlobalOptions,
  parseOptions,
  shellQuote
};
