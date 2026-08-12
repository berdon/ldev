"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  buildRequest,
  buildV6HostRequest,
  isRecoverableConflict,
  recordForThing
} = require("../src/plugins/pihole");
const { mergeResourceTypes, normalizeConfiguredResources, normalizePluginRequests } = require("../src/plugins");

test("builds Pi-hole v6 DNS host requests", () => {
  const record = {
    name: "app",
    host: "app.ldev.localhost",
    domain: "app.dev.home.arpa",
    ip: "10.0.0.2"
  };

  const addRequest = buildV6HostRequest(
    { baseUrl: "http://pihole.local" },
    record,
    "add",
    { sid: "sid-value" }
  );
  const deleteRequest = buildV6HostRequest(
    { baseUrl: "http://pihole.local" },
    record,
    "delete",
    { sid: "sid-value" }
  );

  assert.equal(addRequest.method, "PUT");
  assert.equal(
    addRequest.url.toString(),
    "http://pihole.local/api/config/dns/hosts/10.0.0.2%20app.dev.home.arpa"
  );
  assert.equal(addRequest.headers["X-FTL-SID"], "sid-value");
  assert.equal(deleteRequest.method, "DELETE");
});

test("builds Pi-hole v5 custom DNS add requests", () => {
  process.env.LDEV_TEST_PIHOLE_TOKEN = "token-value";
  const record = recordForThing(
    { domainTemplate: "{{host}}", targetIp: "10.0.0.2" },
    { name: "app", host: "app.ldev.localhost" }
  );

  const request = buildRequest(
    {
      baseUrl: "http://pihole.local",
      tokenEnv: "LDEV_TEST_PIHOLE_TOKEN"
    },
    record,
    "add"
  );

  assert.equal(request.method, "GET");
  assert.equal(
    request.url.toString(),
    "http://pihole.local/admin/api.php?customdns=&action=add&domain=app.ldev.localhost&ip=10.0.0.2&auth=token-value"
  );
});

test("builds Pi-hole v5 custom DNS delete requests", () => {
  const record = {
    name: "app",
    host: "app.ldev.localhost",
    domain: "app.example.test",
    ip: "10.0.0.2"
  };

  const request = buildRequest({ baseUrl: "http://pihole.local" }, record, "delete");

  assert.equal(
    request.url.toString(),
    "http://pihole.local/admin/api.php?customdns&action=delete&domain=app.example.test&ip=10.0.0.2"
  );
});

test("recognizes recoverable Pi-hole duplicate host errors", () => {
  const conflict = new Error("Pi-hole request failed with HTTP 409: already exists");
  conflict.statusCode = 409;
  assert.equal(isRecoverableConflict(conflict), true);

  const duplicate = new Error("Pi-hole request failed with HTTP 400: duplicate entry");
  assert.equal(isRecoverableConflict(duplicate), true);

  const alreadyPresent = new Error("Pi-hole request failed with HTTP 400: Item already present");
  alreadyPresent.body = '{"error":{"message":"Item already present","hint":"Uniqueness of items is enforced"}}';
  assert.equal(isRecoverableConflict(alreadyPresent), true);

  const authFailure = new Error("Pi-hole request failed with HTTP 401: unauthorized");
  authFailure.statusCode = 401;
  assert.equal(isRecoverableConflict(authFailure), false);
});

test("maps legacy top-level Pi-hole plugin to the DNS provider", () => {
  assert.deepEqual(normalizePluginRequests({
    pihole: {
      enabled: true,
      baseUrl: "http://pihole.local"
    }
  }), {
    dns: {
      enabled: true,
      provider: "pihole",
      pihole: {
        enabled: true,
        baseUrl: "http://pihole.local"
      }
    }
  });
});

test("rejects multiple DNS providers", () => {
  assert.throws(
    () => normalizePluginRequests({
      dns: {
        enabled: true,
        provider: "hosts"
      },
      pihole: {
        enabled: true,
        baseUrl: "http://pihole.local"
      }
    }),
    /only one DNS provider/i
  );
});

test("normalizes configured resource request policies", () => {
  assert.deepEqual(normalizeConfiguredResources({
    "vonage-number": {
      requestPolicy: { modes: ["draw", "specific"], drawStrategy: "random" },
      defaultMode: "draw",
      items: ["+15551230001"]
    }
  }), [
    {
      type: "vonage-number",
      description: "",
      requestPolicy: { modes: ["draw", "specific"], drawStrategy: "random" },
      defaultMode: "draw",
      items: [{ id: "+15551230001", value: "+15551230001", metadata: {} }]
    }
  ]);
});

test("rejects unsupported resource request policies", () => {
  assert.throws(
    () => normalizeConfiguredResources({
      device: {
        requestPolicy: { modes: ["lease"] },
        items: ["iphone-1"]
      }
    }),
    /Unsupported resource request mode/
  );
  assert.throws(
    () => normalizeConfiguredResources({
      device: {
        requestPolicy: { drawStrategy: "round-robin" },
        items: ["iphone-1"]
      }
    }),
    /Unsupported resource draw strategy/
  );
});

test("merges plugin-provided resource request policies", () => {
  assert.deepEqual(mergeResourceTypes([
    {
      type: "hardware-lab",
      requestPolicy: { modes: ["specific"], drawStrategy: "first-available" },
      defaultMode: "specific",
      items: ["bench-1"]
    },
    {
      type: "hardware-lab",
      items: ["bench-2"]
    }
  ]), [
    {
      type: "hardware-lab",
      description: "",
      requestPolicy: { modes: ["specific"], drawStrategy: "first-available" },
      defaultMode: "specific",
      items: [
        { id: "bench-1", value: "bench-1", metadata: {} },
        { id: "bench-2", value: "bench-2", metadata: {} }
      ]
    }
  ]);
});
