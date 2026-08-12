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

function loadResourceTypes(config) {
  const pluginConfig = readJsonIfExists(config.pluginConfigPath, { plugins: {}, resources: {} });
  const configured = normalizeConfiguredResources(pluginConfig.resources);
  const provided = [];
  for (const plugin of loadPlugins(config)) {
    if (Array.isArray(plugin.resourceTypes)) {
      provided.push(...plugin.resourceTypes);
    }
  }
  return mergeResourceTypes([...configured, ...provided]);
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

function normalizeConfiguredResources(resources) {
  if (!resources || typeof resources !== "object") {
    return [];
  }
  return Object.entries(resources).map(([type, definition]) => ({
    type,
    description: definition.description || "",
    requestPolicy: normalizeRequestPolicy(definition.requestPolicy),
    defaultMode: definition.defaultMode || definition.mode || "",
    items: normalizeResourceItems(definition.items || definition.values || [])
  }));
}

function normalizeRequestPolicy(policy) {
  if (!policy || typeof policy !== "object") {
    return { modes: ["draw", "specific"], drawStrategy: "first-available" };
  }
  const modes = Array.isArray(policy.modes) && policy.modes.length
    ? policy.modes
    : ["draw", "specific"];
  for (const mode of modes) {
    if (!["draw", "specific"].includes(mode)) {
      throw new Error(`Unsupported resource request mode: ${mode}`);
    }
  }
  const drawStrategy = policy.drawStrategy || "first-available";
  if (!["first-available", "random"].includes(drawStrategy)) {
    throw new Error(`Unsupported resource draw strategy: ${drawStrategy}`);
  }
  return {
    modes,
    drawStrategy
  };
}

function normalizeResourceItems(items) {
  return items.map((item) => {
    if (typeof item === "string") {
      return { id: item, value: item, metadata: {} };
    }
    return {
      id: String(item.id || item.value || ""),
      value: item.value === undefined ? item.id : item.value,
      metadata: item.metadata && typeof item.metadata === "object" ? item.metadata : {}
    };
  }).filter((item) => item.id);
}

function mergeResourceTypes(types) {
  const merged = new Map();
  for (const type of types) {
    if (!type || !type.type) {
      continue;
    }
    const existing = merged.get(type.type) || {
      type: type.type,
      description: "",
      requestPolicy: { modes: ["draw", "specific"], drawStrategy: "first-available" },
      defaultMode: "",
      items: []
    };
    const itemIds = new Set(existing.items.map((item) => item.id));
    existing.description = existing.description || type.description || "";
    existing.requestPolicy = normalizeRequestPolicy(type.requestPolicy || existing.requestPolicy);
    existing.defaultMode = existing.defaultMode || type.defaultMode || "";
    for (const item of normalizeResourceItems(type.items || [])) {
      if (!itemIds.has(item.id)) {
        existing.items.push(item);
        itemIds.add(item.id);
      }
    }
    merged.set(type.type, existing);
  }
  return Array.from(merged.values()).sort((a, b) => a.type.localeCompare(b.type));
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
      },
      resources: {}
    }, null, 2)}\n`,
    { mode: 0o600 }
  );
  return { path: config.pluginConfigPath, created: true };
}

module.exports = {
  loadPlugins,
  loadResourceTypes,
  mergeResourceTypes,
  normalizeConfiguredResources,
  normalizePluginRequests,
  runHook,
  writeDefaultPluginConfig
};
