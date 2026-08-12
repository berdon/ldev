"use strict";

const fs = require("node:fs");
const path = require("node:path");

const START_MARKER = "# ldev managed hosts start";
const END_MARKER = "# ldev managed hosts end";

function createHostsProvider({ options }) {
  const providerConfig = {
    hostsPath: "/etc/hosts",
    targetIp: "127.0.0.1",
    ...options
  };
  return {
    name: "hosts",
    onAdd: (context) => syncHostsRecord(providerConfig, context.thing, "add"),
    onUpdate: (context) => updateHostsRecord(providerConfig, context.previousThing, context.thing),
    onDelete: (context) => syncHostsRecord(providerConfig, context.thing, "delete")
  };
}

function updateHostsRecord(config, previousThing, thing) {
  const previousRecord = recordForThing(config, previousThing);
  const nextRecord = recordForThing(config, thing);
  if (previousRecord.domain === nextRecord.domain && previousRecord.ip === nextRecord.ip) {
    return syncHostsRecordForRecord(config, nextRecord, "add");
  }
  syncHostsRecordForRecord(config, previousRecord, "delete");
  return syncHostsRecordForRecord(config, nextRecord, "add");
}

function syncHostsRecord(config, thing, action) {
  return syncHostsRecordForRecord(config, recordForThing(config, thing), action);
}

function syncHostsRecordForRecord(config, record, action) {
  if (config.dryRun) {
    return { action, skipped: true, reason: "dry-run", provider: "hosts" };
  }
  const hostsPath = config.hostsPath || "/etc/hosts";
  if (!isWritable(hostsPath)) {
    const message = `${hostsPath} is not writable by this ldev process`;
    if (config.requireWritable === false) {
      return { action, skipped: true, reason: message, provider: "hosts" };
    }
    throw new Error(`${message}. Run ldev through a privileged helper, choose the Pi-hole DNS provider, or set dns.hosts.requireWritable=false to skip.`);
  }
  const current = readTextIfExists(hostsPath);
  const records = parseManagedRecords(current);
  if (action === "delete") {
    delete records[record.domain];
  } else {
    records[record.domain] = record.ip;
  }
  const next = renderHostsFile(current, records);
  if (next !== current) {
    fs.writeFileSync(hostsPath, next, { mode: 0o644 });
  }
  return { action, provider: "hosts", domain: record.domain, ip: record.ip };
}

function recordForThing(config, thing) {
  return {
    name: thing.name,
    host: thing.host,
    domain: renderTemplate(config.domainTemplate || "{{host}}", { thing }),
    ip: config.targetIp || config.ip || "127.0.0.1"
  };
}

function parseManagedRecords(content) {
  const block = managedBlock(content);
  const records = {};
  if (!block) {
    return records;
  }
  for (const line of block.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    const [ip, domain] = trimmed.split(/\s+/);
    if (ip && domain) {
      records[domain] = ip;
    }
  }
  return records;
}

function renderHostsFile(content, records) {
  const entries = Object.entries(records).sort(([a], [b]) => a.localeCompare(b));
  const block = [
    START_MARKER,
    ...entries.map(([domain, ip]) => `${ip}\t${domain}`),
    END_MARKER
  ].join("\n");
  const withoutBlock = removeManagedBlock(content).trimEnd();
  return `${withoutBlock}${withoutBlock ? "\n\n" : ""}${block}\n`;
}

function managedBlock(content) {
  const start = content.indexOf(START_MARKER);
  const end = content.indexOf(END_MARKER);
  if (start === -1 || end === -1 || end < start) {
    return "";
  }
  return content.slice(start + START_MARKER.length, end);
}

function removeManagedBlock(content) {
  const start = content.indexOf(START_MARKER);
  const end = content.indexOf(END_MARKER);
  if (start === -1 || end === -1 || end < start) {
    return content;
  }
  return `${content.slice(0, start)}${content.slice(end + END_MARKER.length)}`;
}

function renderTemplate(template, values) {
  const thing = values.thing || {};
  const replacements = {
    name: thing.name || "",
    host: thing.host || "",
    domain: thing.host || "",
    ip: ""
  };
  return String(template).replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_match, key) => {
    if (!(key in replacements)) {
      throw new Error(`Unknown hosts DNS template variable: ${key}`);
    }
    return replacements[key];
  });
}

function isWritable(filePath) {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    if (!fs.existsSync(filePath)) {
      fs.writeFileSync(filePath, "");
    }
    fs.accessSync(filePath, fs.constants.W_OK);
    return true;
  } catch (_error) {
    return false;
  }
}

function readTextIfExists(filePath) {
  try {
    return fs.readFileSync(filePath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") {
      return "";
    }
    throw error;
  }
}

module.exports = {
  END_MARKER,
  START_MARKER,
  createHostsProvider,
  parseManagedRecords,
  recordForThing,
  renderHostsFile,
  syncHostsRecordForRecord
};
