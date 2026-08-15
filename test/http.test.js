"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const { createManager } = require("../src/manager");
const { handleMcpHttpRequest, route } = require("../src/http");

function testConfig() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ldev-http-test-"));
  return {
    root,
    legacyStatePath: path.join(root, "state.json"),
    pidPath: path.join(root, "traefik", "traefik.pid"),
    traefikLogPath: path.join(root, "traefik", "traefik.log"),
    traefikBin: "",
    traefikDynamicPath: path.join(root, "traefik", "dynamic", "ldev.yml"),
    traefikStaticPath: path.join(root, "traefik", "traefik.yml"),
    pluginConfigPath: path.join(root, "plugins", "config.json"),
    piholeConfigPath: path.join(root, "plugins", "pihole.json"),
    hostSuffix: "ldev.localhost",
    bindHost: "127.0.0.1",
    apiPort: 3377,
    traefikHttpPort: 8080,
    traefikDashboardPort: 8081
  };
}

test("handles MCP tools/list over HTTP JSON-RPC", async () => {
  const manager = createManager(testConfig());

  const response = await handleMcpHttpRequest(manager, {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list"
  });

  assert.equal(response.jsonrpc, "2.0");
  assert.equal(response.id, 1);
  assert.ok(response.result.tools.some((tool) => tool.name === "ldev_add_thing"));
});

test("routes POST /mcp to MCP JSON-RPC handling", async () => {
  const manager = createManager(testConfig());

  const response = await route(
    manager,
    "POST",
    new URL("http://localhost/mcp"),
    {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "ldev_list_things",
        arguments: {}
      }
    }
  );

  assert.equal(response.id, 2);
  assert.match(response.result.content[0].text, /"things": \[\]/);
});

test("routes resource lease HTTP endpoints", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ldev-http-test-"));
  const config = testConfig(root);
  fs.mkdirSync(path.dirname(config.pluginConfigPath), { recursive: true });
  fs.writeFileSync(
    config.pluginConfigPath,
    JSON.stringify({
      resources: {
        "vonage-number": {
          items: ["+15551230001"]
        }
      }
    })
  );
  const manager = createManager(config);

  const types = await route(manager, "GET", new URL("http://localhost/api/resources/types"), null);
  assert.equal(types.resourceTypes[0].type, "vonage-number");

  const leased = await route(
    manager,
    "POST",
    new URL("http://localhost/api/resources/leases"),
    { type: "vonage-number", mode: "draw", owner: "agent-a" }
  );
  assert.equal(leased.resourceLease.resourceId, "+15551230001");
  assert.equal(leased.resourceLease.requestMode, "draw");

  const returned = await route(
    manager,
    "DELETE",
    new URL(`http://localhost/api/resources/leases/${encodeURIComponent(leased.resourceLease.id)}`),
    null
  );
  assert.equal(returned.resourceLease.id, leased.resourceLease.id);
});

test("routes idempotent resource requests over HTTP and MCP", async () => {
  const config = testConfig();
  fs.mkdirSync(path.dirname(config.pluginConfigPath), { recursive: true });
  fs.writeFileSync(
    config.pluginConfigPath,
    JSON.stringify({
      resources: {
        "vonage-number": {
          items: ["+15551230001", "+15551230002"]
        }
      }
    })
  );
  const manager = createManager(config);

  const first = await route(
    manager,
    "POST",
    new URL("http://localhost/api/resources/leases"),
    {
      type: "vonage-number",
      mode: "draw",
      requestKey: "agent-a:sms-test",
      owner: "agent-a",
      purpose: "sms-test"
    }
  );
  const repeated = await handleMcpHttpRequest(manager, {
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: {
      name: "ldev_request_resource",
      arguments: {
        type: "vonage-number",
        mode: "draw",
        requestKey: "agent-a:sms-test",
        owner: "agent-a",
        purpose: "sms-test"
      }
    }
  });
  const body = JSON.parse(repeated.result.content[0].text);

  assert.equal(body.resourceLease.id, first.resourceLease.id);
  assert.equal(body.resourceLease.idempotent, true);
});
