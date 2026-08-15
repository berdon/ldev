"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const DEFAULT_ROOT = path.join(os.homedir(), ".local", "share", "ldev");

function loadServiceEnv(env = process.env) {
  const root = env.LDEV_HOME || DEFAULT_ROOT;
  const envPath = env.LDEV_ENV_FILE || path.join(root, "service.env");
  if (!fs.existsSync(envPath)) {
    return { path: envPath, loaded: false, values: [] };
  }
  const loaded = [];
  const raw = fs.readFileSync(envPath, "utf8");
  for (const [lineIndex, line] of raw.split(/\r?\n/).entries()) {
    const parsed = parseEnvLine(line, lineIndex + 1, envPath);
    if (!parsed) {
      continue;
    }
    if (env[parsed.key] === undefined) {
      env[parsed.key] = parsed.value;
      loaded.push(parsed.key);
    }
  }
  return { path: envPath, loaded: true, values: loaded };
}

function resolveConfig(env = process.env) {
  const root = env.LDEV_HOME || DEFAULT_ROOT;
  return {
    root,
    serviceEnvPath: env.LDEV_ENV_FILE || path.join(root, "service.env"),
    legacyStatePath: env.LDEV_LEGACY_STATE || path.join(root, "state.json"),
    databasePath: env.LDEV_DB || path.join(root, "state.sqlite"),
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
    traefikCertPath:
      env.LDEV_TRAEFIK_CERT ||
      path.join(root, "traefik", "certs", "ldev.crt"),
    traefikKeyPath:
      env.LDEV_TRAEFIK_KEY ||
      path.join(root, "traefik", "certs", "ldev.key"),
    pluginConfigPath:
      env.LDEV_PLUGIN_CONFIG ||
      path.join(root, "plugins", "config.json"),
    piholeConfigPath:
      env.LDEV_PIHOLE_CONFIG ||
      path.join(root, "plugins", "pihole.json"),
    hostSuffix: env.LDEV_HOST_SUFFIX || "ldev.localhost",
    bindHost: env.LDEV_BIND_HOST || "127.0.0.1",
    trustCertificate: env.LDEV_TRUST_CERT !== "0",
    apiPort: parseInteger(env.LDEV_API_PORT, 3377),
    traefikHttpPort: parseInteger(env.LDEV_TRAEFIK_HTTP_PORT, 8080),
    traefikHttpsPort: parseInteger(env.LDEV_TRAEFIK_HTTPS_PORT, 443),
    traefikDashboardPort: parseInteger(env.LDEV_TRAEFIK_DASHBOARD_PORT, 8081)
  };
}

function ensureDirectories(config) {
  for (const filePath of [
    config.serviceEnvPath,
    config.legacyStatePath,
    config.databasePath,
    config.pidPath,
    config.traefikLogPath,
    config.traefikDynamicPath,
    config.traefikStaticPath,
    config.traefikCertPath,
    config.traefikKeyPath,
    config.pluginConfigPath,
    config.piholeConfigPath
  ]) {
    if (!filePath) {
      continue;
    }
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
  }
}

function parseEnvLine(line, lineNumber, filePath) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("#")) {
    return null;
  }
  const withoutExport = trimmed.startsWith("export ") ? trimmed.slice("export ".length).trim() : trimmed;
  const equalsIndex = withoutExport.indexOf("=");
  if (equalsIndex <= 0) {
    throw new Error(`Invalid env line ${lineNumber} in ${filePath}: expected KEY=value`);
  }
  const key = withoutExport.slice(0, equalsIndex).trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
    throw new Error(`Invalid env key on line ${lineNumber} in ${filePath}: ${key}`);
  }
  return {
    key,
    value: unquoteEnvValue(withoutExport.slice(equalsIndex + 1).trim())
  };
}

function unquoteEnvValue(value) {
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1);
  }
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return value
      .slice(1, -1)
      .replace(/\\n/g, "\n")
      .replace(/\\r/g, "\r")
      .replace(/\\t/g, "\t")
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, "\\");
  }
  return value;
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
  loadServiceEnv,
  parseEnvLine,
  resolveConfig
};
