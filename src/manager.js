"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { resolveConfig } = require("./config");
const { assertPortAvailable, assertValidPort } = require("./ports");
const { loadState, saveState, updateState } = require("./state");
const { writeTraefikFiles } = require("./traefik");
const { loadResourceTypes, runHook, writeDefaultPluginConfig } = require("./plugins");
const { writeDefaultPiholeConfig } = require("./plugins/pihole");
const {
  listActiveLeases,
  requestLease,
  returnLease
} = require("./resource-store");
const {
  listResources: listResourceItems,
  listResourceTypes
} = require("./resources");

function createManager(config = resolveConfig()) {
  return {
    config,
    listThings,
    getThing,
    addThing,
    updateThing,
    removeThing,
    reservePort,
    releasePort,
    listResourceTypes: listResourcesTypesCommand,
    listResources,
    requestResource,
    returnResource,
    initPluginConfig,
    render,
    traefikUp,
    traefikDown
  };

  function listThings() {
    const state = loadState(config);
    return Object.values(state.things).sort((a, b) => a.name.localeCompare(b.name));
  }

  function getThing(name) {
    const state = loadState(config);
    return state.things[name] || null;
  }

  async function addThing(input) {
    const name = normalizeName(input.name);
    const targetPort = parsePort(input.targetPort || input.port);
    const targetHost = input.targetHost || "127.0.0.1";
    const host = input.host || `${name}.${config.hostSuffix}`;
    if (!input.allowInUse) {
      await assertPortAvailable(targetPort, targetHost);
    }
    const previousState = loadState(config);
    const thing = updateState(config, (state) => {
      if (state.things[name]) {
        throw new Error(`Thing already exists: ${name}`);
      }
      for (const existingThing of Object.values(state.things)) {
        if (existingThing.host === host) {
          throw new Error(`Host already registered: ${host}`);
        }
        if (!input.allowInUse && existingThing.targetHost === targetHost && existingThing.targetPort === targetPort) {
          throw new Error(`Target already registered: ${targetHost}:${targetPort}`);
        }
      }
      state.things[name] = {
        name,
        host,
        targetHost,
        targetPort,
        allowInUse: Boolean(input.allowInUse),
        url: formatRouteUrl(host, config.traefikHttpPort),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      if (!state.portReservations[String(targetPort)]) {
        state.portReservations[String(targetPort)] = {
          port: targetPort,
          host: targetHost,
          owner: name,
          purpose: "thing-target",
          updatedAt: new Date().toISOString()
        };
      }
      return state.things[name];
    });
    await persistWithHooks({
      config,
      previousState,
      nextState: loadState(config),
      hookName: "onAdd",
      context: { thing }
    });
    return thing;
  }

  async function updateThing(name, input) {
    const normalized = normalizeName(name);
    const previousState = loadState(config);
    const existing = previousState.things[normalized];
    if (!existing) {
      throw new Error(`Thing not found: ${normalized}`);
    }
    const targetPort =
      input.targetPort !== undefined || input.port !== undefined
        ? parsePort(input.targetPort || input.port)
        : existing.targetPort;
    const targetHost = input.targetHost || existing.targetHost;
    const host = input.host || input.routeHost || existing.host;
    const portChanged = existing.targetHost !== targetHost || existing.targetPort !== targetPort;
    if (portChanged && !input.allowInUse) {
      await assertPortAvailable(targetPort, targetHost);
    }
    const result = updateState(config, (state) => {
      const current = state.things[normalized];
      if (!current) {
        throw new Error(`Thing not found: ${normalized}`);
      }
      for (const thing of Object.values(state.things)) {
        if (thing.name === normalized) {
          continue;
        }
        if (thing.host === host) {
          throw new Error(`Host already registered: ${host}`);
        }
        if (!input.allowInUse && thing.targetHost === targetHost && thing.targetPort === targetPort) {
          throw new Error(`Target already registered: ${targetHost}:${targetPort}`);
        }
      }
      const previousThing = { ...current };
      state.things[normalized] = {
        ...current,
        host,
        targetHost,
        targetPort,
        allowInUse:
          input.allowInUse === undefined ? current.allowInUse : Boolean(input.allowInUse),
        url: formatRouteUrl(host, config.traefikHttpPort),
        updatedAt: new Date().toISOString()
      };
      if (portChanged) {
        const previousReservation = state.portReservations[String(current.targetPort)];
        if (previousReservation && previousReservation.owner === normalized) {
          delete state.portReservations[String(current.targetPort)];
        }
      }
      if (!state.portReservations[String(targetPort)]) {
        state.portReservations[String(targetPort)] = {
          port: targetPort,
          host: targetHost,
          owner: normalized,
          purpose: "thing-target",
          updatedAt: new Date().toISOString()
        };
      }
      return { previousThing, thing: state.things[normalized] };
    });
    await persistWithHooks({
      config,
      previousState,
      nextState: loadState(config),
      hookName: "onUpdate",
      context: result
    });
    return result.thing;
  }

  async function removeThing(name) {
    const normalized = normalizeName(name);
    const previousState = loadState(config);
    const existing = previousState.things[normalized];
    if (!existing) {
      throw new Error(`Thing not found: ${normalized}`);
    }
    const removed = updateState(config, (state) => {
      const current = state.things[normalized];
      if (!current) {
        throw new Error(`Thing not found: ${normalized}`);
      }
      delete state.things[normalized];
      const reservation = state.portReservations[String(current.targetPort)];
      if (reservation && reservation.owner === normalized) {
        delete state.portReservations[String(current.targetPort)];
      }
      return current;
    });
    await persistWithHooks({
      config,
      previousState,
      nextState: loadState(config),
      hookName: "onDelete",
      context: { thing: removed }
    });
    return removed;
  }

  async function reservePort(input) {
    const port = parsePort(input.port);
    const owner = normalizeName(input.owner);
    const host = input.host || "127.0.0.1";
    await assertPortAvailable(port, host);
    return updateState(config, (state) => {
      if (state.portReservations[String(port)]) {
        throw new Error(`Port already reserved: ${port}`);
      }
      state.portReservations[String(port)] = {
        port,
        host,
        owner,
        purpose: input.purpose || "manual",
        updatedAt: new Date().toISOString()
      };
      return state.portReservations[String(port)];
    });
  }

  function releasePort(port) {
    const parsed = parsePort(port);
    return updateState(config, (state) => {
      const existing = state.portReservations[String(parsed)];
      if (!existing) {
        throw new Error(`Port is not reserved: ${parsed}`);
      }
      delete state.portReservations[String(parsed)];
      return existing;
    });
  }

  function listResourcesTypesCommand() {
    return listResourceTypes(loadResourceTypes(config), listActiveLeases(config));
  }

  function listResources(input = {}) {
    return listResourceItems(loadResourceTypes(config), listActiveLeases(config), input.type);
  }

  function requestResource(input) {
    return requestLease(config, loadResourceTypes(config), input);
  }

  function returnResource(input) {
    return returnLease(config, input);
  }

  function initPluginConfig() {
    return {
      pluginConfig: writeDefaultPluginConfig(config),
      piholeConfig: writeDefaultPiholeConfig(config)
    };
  }

  function render() {
    const state = loadState(config);
    writeTraefikFiles(state, config);
    return {
      traefikStaticPath: config.traefikStaticPath,
      traefikDynamicPath: config.traefikDynamicPath,
      pidPath: config.pidPath,
      logPath: config.traefikLogPath
    };
  }

  function traefikUp() {
    render();
    const existingPid = readPid(config.pidPath);
    if (existingPid && isProcessRunning(existingPid)) {
      return { status: "already-running", pid: existingPid, pidPath: config.pidPath };
    }
    const traefikBin = resolveTraefikBin(config.traefikBin);
    fs.mkdirSync(path.dirname(config.traefikLogPath), { recursive: true });
    const logFd = fs.openSync(config.traefikLogPath, "a");
    const child = childProcess.spawn(traefikBin, [`--configFile=${config.traefikStaticPath}`], {
      detached: true,
      stdio: ["ignore", logFd, logFd]
    });
    fs.writeFileSync(config.pidPath, `${child.pid}\n`);
    child.unref();
    fs.closeSync(logFd);
    try {
      waitForStartup(child.pid, config.traefikHttpPort, config.traefikLogPath);
    } catch (error) {
      fs.rmSync(config.pidPath, { force: true });
      throw error;
    }
    return { status: "started", pid: child.pid, pidPath: config.pidPath, logPath: config.traefikLogPath };
  }

  function traefikDown() {
    const pid = readPid(config.pidPath);
    if (!pid) {
      return { status: "not-running", pidPath: config.pidPath };
    }
    if (isProcessRunning(pid)) {
      process.kill(pid, "SIGTERM");
    }
    fs.rmSync(config.pidPath, { force: true });
    return { status: "stopped", pid, pidPath: config.pidPath };
  }
}

async function persistWithHooks({ config, previousState, nextState, hookName, context }) {
  saveState(config, nextState);
  writeTraefikFiles(nextState, config);
  try {
    await runHook(config, hookName, context);
  } catch (error) {
    saveState(config, previousState);
    writeTraefikFiles(previousState, config);
    throw new Error(`Plugin hook ${hookName} failed; ldev state was rolled back: ${error.message}`);
  }
}

function resolveTraefikBin(configured) {
  const candidates = [
    configured,
    process.env.LDEV_TRAEFIK_BIN,
    "/opt/homebrew/bin/traefik",
    "/usr/local/bin/traefik",
    "/usr/bin/traefik"
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  const found = childProcess.spawnSync("sh", ["-c", "command -v traefik"], {
    encoding: "utf8"
  });
  if (found.status === 0 && found.stdout.trim()) {
    return found.stdout.trim();
  }
  throw new Error("Unable to find traefik. Install Traefik or set LDEV_TRAEFIK_BIN.");
}

function readPid(pidPath) {
  try {
    const raw = fs.readFileSync(pidPath, "utf8").trim();
    const pid = Number.parseInt(raw, 10);
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch (_error) {
    return null;
  }
}

function isProcessRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (_error) {
    return false;
  }
}

function waitForStartup(pid, port, logPath) {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    if (!isProcessRunning(pid)) {
      throw new Error(`Traefik exited during startup. Log tail:\n${tailFile(logPath)}`);
    }
    if (isPortListening(port)) {
      sleep(500);
      return;
    }
    sleep(100);
  }
  throw new Error(`Traefik did not start listening on 127.0.0.1:${port}. Log tail:\n${tailFile(logPath)}`);
}

function isPortListening(port) {
  const script = `
    const net = require("node:net");
    const socket = net.connect({ host: "127.0.0.1", port: Number(process.argv[1]) });
    socket.once("connect", () => { socket.destroy(); process.exit(0); });
    socket.once("error", () => process.exit(1));
    setTimeout(() => { socket.destroy(); process.exit(1); }, 250);
  `;
  const result = childProcess.spawnSync(process.execPath, ["-e", script, String(port)], {
    stdio: "ignore"
  });
  return result.status === 0;
}

function sleep(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

function tailFile(filePath) {
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    return raw.split(/\r?\n/).slice(-20).join("\n");
  } catch (error) {
    return `Unable to read ${filePath}: ${error.message}`;
  }
}

function normalizeName(value) {
  if (!value || typeof value !== "string") {
    throw new Error("Expected non-empty name");
  }
  const normalized = value.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(normalized)) {
    throw new Error("Names must be lowercase DNS labels using letters, numbers, and hyphens");
  }
  return normalized;
}

function parsePort(value) {
  const port = typeof value === "number" ? value : Number.parseInt(String(value || ""), 10);
  assertValidPort(port);
  return port;
}

function formatRouteUrl(host, port) {
  return port === 80 ? `http://${host}` : `http://${host}:${port}`;
}

module.exports = {
  createManager,
  formatRouteUrl,
  normalizeName,
  parsePort
};
