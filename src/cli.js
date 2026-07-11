"use strict";

const { createManager } = require("./manager");
const { loadServiceEnv, resolveConfig } = require("./config");

async function main(argv) {
  loadServiceEnv();
  const manager = createManager(resolveConfig());
  const [command, ...args] = argv;
  if (!command || command === "help" || command === "--help" || command === "-h") {
    printHelp();
    return;
  }
  if (command === "list") {
    printJson({ things: manager.listThings() });
    return;
  }
  if (command === "add") {
    const name = args.shift();
    const options = parseOptions(args);
    printJson({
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
    printJson({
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
    printJson({ thing: await manager.removeThing(args[0]) });
    return;
  }
  if (command === "reserve-port") {
    const options = parseOptions(args);
    printJson({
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
    printJson({ reservation: manager.releasePort(args[0]) });
    return;
  }
  if (command === "plugins" && args[0] === "init") {
    printJson(manager.initPluginConfig());
    return;
  }
  if (command === "render") {
    printJson(manager.render());
    return;
  }
  if (command === "up") {
    printJson(manager.traefikUp());
    return;
  }
  if (command === "down") {
    printJson(manager.traefikDown());
    return;
  }
  throw new Error(`Unknown command: ${command}`);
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

Commands:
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

Environment:
  LDEV_HOME                      State/config root, defaults to ~/.local/share/ldev
  LDEV_HOST_SUFFIX               Default routing suffix, defaults to ldev.localhost
  LDEV_API_PORT                  REST API port, defaults to 3377
  LDEV_TRAEFIK_HTTP_PORT         Traefik HTTP entrypoint, defaults to 8080
  LDEV_TRAEFIK_DASHBOARD_PORT    Traefik dashboard published port, defaults to 8081`);
}

function printJson(value) {
  console.log(JSON.stringify(value, null, 2));
}

module.exports = {
  main,
  parseOptions
};
