"use strict";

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
  if (command === "list") {
    output.write({ things: manager.listThings() }, "list");
    return;
  }
  if (command === "add") {
    const name = args.shift();
    const options = parseOptions(args);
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
  if (command === "update") {
    const name = args.shift();
    const options = parseOptions(args);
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
  if (command === "remove") {
    output.write({ thing: await manager.removeThing(args[0]) }, "remove");
    return;
  }
  if (command === "reserve-port") {
    const options = parseOptions(args);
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
  if (command === "release-port") {
    output.write({ reservation: manager.releasePort(args[0]) }, "release-port");
    return;
  }
  if (command === "plugins" && args[0] === "init") {
    output.write(manager.initPluginConfig(), "plugins-init");
    return;
  }
  if (command === "render") {
    output.write(manager.render(), "render");
    return;
  }
  if (command === "up") {
    output.write(manager.traefikUp(), "up");
    return;
  }
  if (command === "down") {
    output.write(manager.traefikDown(), "down");
    return;
  }
  throw new Error(`Unknown command: ${command}`);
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
  console.log(`ldev - local dev environment manager

Usage:
  ldev [--json] <command> [options]

Commands:
  list
      List registered local development things.

  add <name> --port <local-port> [--host 127.0.0.1] [--route-host <fqdn>] [--allow-in-use]
      Register a reverse-proxied local service and reserve its target port.

  update <name> [--port <local-port>] [--host 127.0.0.1] [--route-host <fqdn>] [--allow-in-use]
      Update a registered service and run update hooks.

  remove <name>
      Remove a registered service and release its owned target-port reservation.

  reserve-port --port <port> --owner <name> [--purpose text] [--host 127.0.0.1]
      Reserve a port before a local server is ready to route.

  release-port <port>
      Release a manual port reservation.

  plugins init
      Create default plugin and Pi-hole plugin configuration files.

  render
      Regenerate Traefik static and dynamic configuration files.

  up
      Render config and start the local Traefik process.

  down
      Stop the local Traefik process.

Output:
  TTY sessions print readable summaries.
  Non-TTY sessions print JSON.
  --json forces JSON output.

Environment:
  LDEV_HOME                      State/config root, defaults to ~/.local/share/ldev
  LDEV_ENV_FILE                  Optional service defaults file, defaults to $LDEV_HOME/service.env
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
  ldev add app --port 5173
  ldev add docs --port 3000 --allow-in-use
  ldev update app --port 3000
  ldev --json list`);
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
  if (command === "plugins-init") {
    return [
      "Plugin configuration ready",
      `  Plugin config: ${value.pluginConfig.path} (${value.pluginConfig.created ? "created" : "existing"})`,
      `  Pi-hole config: ${value.piholeConfig.path} (${value.piholeConfig.created ? "created" : "existing"})`
    ].join("\n");
  }
  return formatJson(value);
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
  main,
  parseGlobalOptions,
  parseOptions
};
