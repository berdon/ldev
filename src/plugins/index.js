"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { createDnsPlugin } = require("../dns");

const BUILTIN_PLUGINS = {
  dns: createDnsPlugin
};

async function runHook(config, hookName, context) {
  const plugins = loadPlugins(config);
  const results = [];
  for (const plugin of plugins) {
    const hook = plugin[hookName];
    if (typeof hook !== "function") {
      continue;
    }
    results.push({
      plugin: plugin.name,
      result: await hook(context)
    });
  }
  return results;
}

function loadPlugins(config) {
  const pluginConfig = readJsonIfExists(config.pluginConfigPath, { plugins: {} });
  const requested = pluginConfig.plugins && typeof pluginConfig.plugins === "object"
    ? pluginConfig.plugins
    : {};
  const normalized = normalizePluginRequests(requested);
  const plugins = [];
  for (const [name, options] of Object.entries(normalized)) {
    if (!options || options.enabled === false) {
      continue;
    }
    const createPlugin = BUILTIN_PLUGINS[name];
    if (!createPlugin) {
      throw new Error(`Unknown plugin: ${name}`);
    }
    plugins.push(createPlugin({
      config,
      options: options === true ? {} : options
    }));
  }
  return plugins;
}

function readJsonIfExists(filePath, fallback) {
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    if (!raw.trim()) {
      return fallback;
    }
    return JSON.parse(raw);
  } catch (error) {
    if (error.code === "ENOENT") {
      return fallback;
    }
    throw new Error(`Unable to read plugin config ${filePath}: ${error.message}`);
  }
}

function normalizePluginRequests(requested) {
  if (!isEnabled(requested.pihole)) {
    return requested;
  }
  if (isEnabled(requested.dns)) {
    throw new Error("Configure only one DNS provider: use plugins.dns.provider instead of enabling both plugins.dns and legacy plugins.pihole");
  }
  const { pihole, ...rest } = requested;
  return {
    ...rest,
    dns: {
      enabled: true,
      provider: "pihole",
      pihole: pihole === true ? {} : pihole
    }
  };
}

function isEnabled(options) {
  return Boolean(options) && options.enabled !== false;
}

function writeDefaultPluginConfig(config) {
  if (fs.existsSync(config.pluginConfigPath)) {
    return { path: config.pluginConfigPath, created: false };
  }
  fs.mkdirSync(path.dirname(config.pluginConfigPath), { recursive: true });
    fs.writeFileSync(
    config.pluginConfigPath,
    `${JSON.stringify({
      plugins: {
        dns: {
          enabled: true,
          provider: "hosts",
          hosts: {
            hostsPath: "/etc/hosts",
            targetIp: "127.0.0.1",
            requireWritable: false
          }
        }
      }
    }, null, 2)}\n`,
    { mode: 0o600 }
  );
  return { path: config.pluginConfigPath, created: true };
}

module.exports = {
  loadPlugins,
  normalizePluginRequests,
  runHook,
  writeDefaultPluginConfig
};
