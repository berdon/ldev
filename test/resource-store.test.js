"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const { listActiveLeases, openDatabase, requestLease, returnLease } = require("../src/resource-store");

function testConfig() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ldev-store-test-"));
  return {
    root,
    legacyStatePath: path.join(root, "state.json"),
    databasePath: path.join(root, "state.sqlite"),
    pidPath: path.join(root, "traefik", "traefik.pid"),
    traefikLogPath: path.join(root, "traefik", "traefik.log"),
    traefikDynamicPath: path.join(root, "traefik", "dynamic", "ldev.yml"),
    traefikStaticPath: path.join(root, "traefik", "traefik.yml"),
    traefikCertPath: path.join(root, "traefik", "certs", "ldev.crt"),
    traefikKeyPath: path.join(root, "traefik", "certs", "ldev.key"),
    pluginConfigPath: path.join(root, "plugins", "config.json"),
    piholeConfigPath: path.join(root, "plugins", "pihole.json")
  };
}

function types() {
  return [
    {
      type: "vonage-number",
      requestPolicy: { modes: ["draw", "specific"], drawStrategy: "first-available" },
      defaultMode: "draw",
      items: [
        { id: "+15551230001", value: "+15551230001", metadata: {} },
        { id: "+15551230002", value: "+15551230002", metadata: {} }
      ]
    }
  ];
}

test("component: migrates active resource leases from JSON state into SQLite", () => {
  const config = testConfig();
  fs.mkdirSync(path.dirname(config.legacyStatePath), { recursive: true });
  fs.writeFileSync(
    config.legacyStatePath,
    JSON.stringify({
      schemaVersion: 1,
      things: {},
      portReservations: {},
      resourceLeases: {
        "legacy-lease": {
          id: "legacy-lease",
          type: "vonage-number",
          requestMode: "draw",
          drawStrategy: "first-available",
          resourceId: "+15551230001",
          value: "+15551230001",
          owner: "agent-a",
          purpose: "sms-test",
          metadata: {},
          leasedAt: "2026-08-15T00:00:00.000Z"
        }
      }
    })
  );

  const leases = listActiveLeases(config);

  assert.equal(leases["legacy-lease"].resourceId, "+15551230001");
  assert.equal(fs.existsSync(config.databasePath), true);
});

test("component: SQLite resource requests are transactionally idempotent", () => {
  const config = testConfig();

  const first = requestLease(config, types(), {
    type: "vonage-number",
    mode: "draw",
    requestKey: "agent-a:sms-test",
    owner: "agent-a",
    purpose: "sms-test"
  });
  const repeated = requestLease(config, types(), {
    type: "vonage-number",
    mode: "draw",
    requestKey: "agent-a:sms-test",
    owner: "agent-a",
    purpose: "sms-test"
  });

  assert.equal(repeated.id, first.id);
  assert.equal(repeated.idempotent, true);
  assert.equal(Object.keys(listActiveLeases(config)).length, 1);
});

test("component: SQLite leases preserve structured resource values", () => {
  const config = testConfig();
  const [type] = types();
  const lease = requestLease(config, [{
    ...type,
    items: [{ id: "account-1", value: { username: "tester", region: "us" }, metadata: {} }]
  }], {
    type: "vonage-number",
    mode: "draw",
    owner: "agent-a"
  });

  const [listed] = Object.values(listActiveLeases(config));

  assert.deepEqual(lease.value, { username: "tester", region: "us" });
  assert.deepEqual(listed.value, { username: "tester", region: "us" });
});

test("component: SQLite return keeps history and is idempotent", () => {
  const config = testConfig();
  const lease = requestLease(config, types(), {
    type: "vonage-number",
    mode: "draw",
    owner: "agent-a"
  });

  const returned = returnLease(config, { leaseId: lease.id });
  const repeated = returnLease(config, { leaseId: lease.id });
  const db = openDatabase(config);
  try {
    const row = db.prepare("SELECT returned_at FROM resource_leases WHERE id = ?").get(lease.id);
    assert.equal(Boolean(row.returned_at), true);
  } finally {
    db.close();
  }

  assert.equal(returned.id, lease.id);
  assert.equal(repeated.id, lease.id);
  assert.equal(repeated.alreadyReturned, true);
  assert.equal(Object.keys(listActiveLeases(config)).length, 0);
});
