"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const DEFAULT_ROOT = path.join(os.homedir(), ".local", "share", "ldev");

function resolveConfig(env = process.env) {
  const root = env.LDEV_HOME || DEFAULT_ROOT;
  return {
    root,
    statePath: env.LDEV_STATE || path.join(root, "state.json"),
    pidPath: env.LDEV_TRAEFIK_PID || path.join(root, "traefik", "traefik.pid"),
    traefikLogPath:
      env.LDEV_TRAEFIK_LOG || path.join(root, "traefik", "traefik.log"),
    traefikBin: env.LDEV_TRAEFIK_BIN || "",
    traefikDynamicPath:
      env.LDEV_TRAEFIK_DYNAMIC ||
      path.join(root, "traefik", "dynamic", "ldev.yml"),
    traefikStaticPath:
      env.LDEV_TRAEFIK_STATIC ||
      path.join(root, "traefik", "traefik.yml"),
    pluginConfigPath:
      env.LDEV_PLUGIN_CONFIG ||
      path.join(root, "plugins", "config.json"),
    piholeConfigPath:
      env.LDEV_PIHOLE_CONFIG ||
      path.join(root, "plugins", "pihole.json"),
    hostSuffix: env.LDEV_HOST_SUFFIX || "ldev.localhost",
    bindHost: env.LDEV_BIND_HOST || "127.0.0.1",
    apiPort: parseInteger(env.LDEV_API_PORT, 3377),
    traefikHttpPort: parseInteger(env.LDEV_TRAEFIK_HTTP_PORT, 8080),
    traefikDashboardPort: parseInteger(env.LDEV_TRAEFIK_DASHBOARD_PORT, 8081)
  };
}

function ensureDirectories(config) {
  for (const filePath of [
    config.statePath,
    config.pidPath,
    config.traefikLogPath,
    config.traefikDynamicPath,
    config.traefikStaticPath,
    config.pluginConfigPath,
    config.piholeConfigPath
  ]) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
  }
}

function parseInteger(value, fallback) {
  if (value === undefined || value === "") {
    return fallback;
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || String(parsed) !== String(value)) {
    throw new Error(`Expected integer value, got ${value}`);
  }
  return parsed;
}

module.exports = {
  DEFAULT_ROOT,
  ensureDirectories,
  resolveConfig
};
