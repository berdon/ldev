"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const path = require("node:path");

function createPiholePlugin({ config, options }) {
  const pluginConfig = {
    ...readJsonIfExists(config.piholeConfigPath, {}),
    ...options
  };
  return {
    name: "pihole",
    onAdd: (context) => syncRecord(pluginConfig, context.thing, "add"),
    onUpdate: (context) => updateRecord(pluginConfig, context.previousThing, context.thing),
    onDelete: (context) => syncRecord(pluginConfig, context.thing, "delete")
  };
}

async function updateRecord(config, previousThing, thing) {
  const previousRecord = recordForThing(config, previousThing);
  const nextRecord = recordForThing(config, thing);
  if (previousRecord.domain === nextRecord.domain && previousRecord.ip === nextRecord.ip) {
    return reconcileRecord(config, nextRecord, null);
  }
  await syncRecord(config, previousThing, "delete");
  return reconcileRecord(config, nextRecord, previousRecord);
}

async function reconcileRecord(config, record, previousRecord) {
  if (config.dryRun) {
    return { action: "add", skipped: true, reason: "dry-run" };
  }
  try {
    return await syncRecordForRecord(config, record, "add");
  } catch (error) {
    if (!isRecoverableConflict(error)) {
      throw error;
    }
    await syncRecordForRecord(config, record, "delete");
    const result = await syncRecordForRecord(config, record, "add");
    return {
      ...result,
      reconciled: true,
      previousRecord,
      recoveredFrom: error.message
    };
  }
}

async function syncRecord(config, thing, action) {
  if (config.dryRun) {
    return { action, skipped: true, reason: "dry-run" };
  }
  const record = recordForThing(config, thing);
  return syncRecordForRecord(config, record, action);
}

async function syncRecordForRecord(config, record, action) {
  if ((config.apiVersion || "v6") === "v6") {
    return syncRecordV6(config, record, action);
  }
  const request = buildRequest(config, record, action);
  if (request.command) {
    return runCommand(request.command, record, action);
  }
  return sendHttpRequest(request);
}

async function syncRecordV6(config, record, action) {
  if (config.command) {
    const request = buildRequest(config, record, action);
    return runCommand(request.command, record, action);
  }
  const session = await authenticateV6(config);
  try {
    const request = buildV6HostRequest(config, record, action, session);
    return await sendHttpRequest(request);
  } finally {
    if (session.sid && config.logout !== false) {
      await logoutV6(config, session).catch(() => {});
    }
  }
}

function recordForThing(config, thing) {
  const domain = renderTemplate(config.domainTemplate || "{{host}}", { thing });
  const ip = config.targetIp || config.ip || "127.0.0.1";
  return {
    name: thing.name,
    host: thing.host,
    domain,
    ip
  };
}

function buildRequest(config, record, action) {
  if (config.command) {
    return {
      command: renderTemplate(config.command, { record, action })
    };
  }
  if (!config.baseUrl) {
    throw new Error("Pi-hole plugin requires baseUrl or command");
  }
  const token = resolveToken(config);
  const url = new URL(config.baseUrl);
  const pathTemplate =
    action === "delete"
      ? config.deletePath || "/admin/api.php?customdns&action=delete&domain={{domain}}&ip={{ip}}"
      : config.addPath || "/admin/api.php?customdns&action=add&domain={{domain}}&ip={{ip}}";
  const renderedPath = renderTemplate(pathTemplate, { record, action });
  const pathUrl = new URL(renderedPath, url);
  if (token) {
    const authParam = config.authQueryParam || "auth";
    pathUrl.searchParams.set(authParam, token);
  }
  return {
    method: config.method || "GET",
    url: pathUrl,
    headers: config.headers || {},
    expectedStatus: config.expectedStatus || [200],
    timeoutMilliseconds: config.timeoutMilliseconds || 5000
  };
}

function buildV6HostRequest(config, record, action, session) {
  if (!config.baseUrl) {
    throw new Error("Pi-hole plugin requires baseUrl or command");
  }
  const element = `${record.ip} ${record.domain}`;
  const pathTemplate = config.hostPath || "/api/config/dns/hosts/{{element}}";
  const pathUrl = new URL(
    pathTemplate.replace("{{element}}", encodeURIComponent(element)),
    config.baseUrl
  );
  return {
    method: action === "delete" ? "DELETE" : "PUT",
    url: pathUrl,
    headers: {
      "X-FTL-SID": session.sid,
      ...config.headers
    },
    expectedStatus: config.expectedStatus || [200, 201, 204],
    timeoutMilliseconds: config.timeoutMilliseconds || 5000
  };
}

async function authenticateV6(config) {
  const password = resolvePassword(config);
  if (!password) {
    throw new Error("Pi-hole v6 plugin requires passwordEnv or passwordCommand");
  }
  const response = await sendHttpRequest({
    method: "POST",
    url: new URL("/api/auth", config.baseUrl),
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password }),
    expectedStatus: [200],
    timeoutMilliseconds: config.timeoutMilliseconds || 5000
  });
  const parsed = parseJsonResponse(response.body, "Pi-hole auth response");
  const sid = parsed && parsed.session && parsed.session.sid;
  const csrf = parsed && parsed.session && parsed.session.csrf;
  if (!sid) {
    throw new Error("Pi-hole auth response did not include a session SID");
  }
  return { sid, csrf };
}

async function logoutV6(config, session) {
  return sendHttpRequest({
    method: "DELETE",
    url: new URL("/api/auth", config.baseUrl),
    headers: { "X-FTL-SID": session.sid },
    expectedStatus: [200, 204],
    timeoutMilliseconds: config.timeoutMilliseconds || 5000
  });
}

function parseJsonResponse(body, label) {
  try {
    return JSON.parse(body || "{}");
  } catch (error) {
    throw new Error(`${label} was not valid JSON: ${error.message}`);
  }
}

function resolveToken(config) {
  if (config.tokenEnv) {
    return process.env[config.tokenEnv] || "";
  }
  if (config.tokenCommand) {
    const result = childProcess.spawnSync(config.tokenCommand, {
      shell: true,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"]
    });
    if (result.status !== 0) {
      throw new Error(`Pi-hole token command failed: ${result.stderr.trim() || result.status}`);
    }
    return result.stdout.trim();
  }
  return "";
}

function resolvePassword(config) {
  if (config.passwordEnv) {
    return process.env[config.passwordEnv] || "";
  }
  if (config.passwordCommand) {
    const result = childProcess.spawnSync(config.passwordCommand, {
      shell: true,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"]
    });
    if (result.status !== 0) {
      throw new Error(`Pi-hole password command failed: ${result.stderr.trim() || result.status}`);
    }
    return result.stdout.trim();
  }
  return "";
}

function sendHttpRequest(request) {
  return new Promise((resolve, reject) => {
    const transport = request.url.protocol === "https:" ? https : http;
    const req = transport.request(
      request.url,
      {
        method: request.method,
        headers: request.headers,
        timeout: request.timeoutMilliseconds
      },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          body += chunk;
        });
        res.on("end", () => {
          if (!request.expectedStatus.includes(res.statusCode)) {
            const error = new Error(`Pi-hole request failed with HTTP ${res.statusCode}: ${body.slice(0, 300)}`);
            error.statusCode = res.statusCode;
            error.body = body;
            reject(error);
            return;
          }
          resolve({ statusCode: res.statusCode, body });
        });
      }
    );
    req.on("timeout", () => {
      req.destroy(new Error("Pi-hole request timed out"));
    });
    req.on("error", reject);
    if (request.body) {
      req.write(request.body);
    }
    req.end();
  });
}

function isRecoverableConflict(error) {
  if (error && error.statusCode === 409) {
    return true;
  }
  const message = `${error && error.message ? error.message : ""}\n${error && error.body ? error.body : ""}`;
  return /\b(already exists|already present|conflict|duplicate|existing|uniqueness)\b/i.test(message);
}

function runCommand(command, record, action) {
  const result = childProcess.spawnSync(command, {
    shell: true,
    encoding: "utf8",
    env: {
      ...process.env,
      LDEV_PIHOLE_ACTION: action,
      LDEV_PIHOLE_DOMAIN: record.domain,
      LDEV_PIHOLE_IP: record.ip,
      LDEV_THING_NAME: record.name,
      LDEV_THING_HOST: record.host
    }
  });
  if (result.status !== 0) {
    const error = new Error(`Pi-hole command failed: ${result.stderr.trim() || result.status}`);
    error.stderr = result.stderr;
    error.status = result.status;
    throw error;
  }
  return { status: result.status, stdout: result.stdout.trim() };
}

function renderTemplate(template, values) {
  const thing = values.thing || {};
  const record = values.record || {};
  const replacements = {
    action: values.action || "",
    name: record.name || thing.name || "",
    host: record.host || thing.host || "",
    domain: record.domain || "",
    ip: record.ip || ""
  };
  return String(template).replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_match, key) => {
    if (!(key in replacements)) {
      throw new Error(`Unknown Pi-hole template variable: ${key}`);
    }
    return encodeURIComponent(replacements[key]);
  });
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
    throw new Error(`Unable to read Pi-hole config ${filePath}: ${error.message}`);
  }
}

function writeDefaultPiholeConfig(config) {
  if (fs.existsSync(config.piholeConfigPath)) {
    return { path: config.piholeConfigPath, created: false };
  }
  fs.mkdirSync(path.dirname(config.piholeConfigPath), { recursive: true });
  fs.writeFileSync(
    config.piholeConfigPath,
    `${JSON.stringify({
      baseUrl: "http://pi.hole",
      apiVersion: "v6",
      passwordEnv: "LDEV_PIHOLE_PASSWORD",
      domainTemplate: "{{host}}",
      targetIp: "127.0.0.1"
    }, null, 2)}\n`,
    { mode: 0o600 }
  );
  return { path: config.piholeConfigPath, created: true };
}

module.exports = {
  buildRequest,
  buildV6HostRequest,
  createPiholePlugin,
  isRecoverableConflict,
  recordForThing,
  writeDefaultPiholeConfig
};
