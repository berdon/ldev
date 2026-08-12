"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  parseManagedRecords,
  renderHostsFile,
  syncHostsRecordForRecord
} = require("../src/dns/hosts");
const { normalizeDnsConfig } = require("../src/dns");

test("renders ldev records inside a bounded hosts block", () => {
  const current = ["127.0.0.1 localhost", "", "# existing comment", ""].join("\n");
  const next = renderHostsFile(current, {
    "api.ldev.localhost": "127.0.0.1",
    "app.ldev.localhost": "127.0.0.1"
  });

  assert.match(next, /127\.0\.0\.1 localhost/);
  assert.match(next, /# ldev managed hosts start/);
  assert.match(next, /127\.0\.0\.1\tapi\.ldev\.localhost/);
  assert.match(next, /127\.0\.0\.1\tapp\.ldev\.localhost/);
  assert.match(next, /# ldev managed hosts end/);
  assert.deepEqual(parseManagedRecords(next), {
    "api.ldev.localhost": "127.0.0.1",
    "app.ldev.localhost": "127.0.0.1"
  });
});

test("updates and deletes records in a test hosts file", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ldev-hosts-test-"));
  const hostsPath = path.join(root, "hosts");
  fs.writeFileSync(hostsPath, "127.0.0.1 localhost\n");

  syncHostsRecordForRecord(
    { hostsPath, targetIp: "127.0.0.1" },
    { domain: "app.ldev.localhost", ip: "127.0.0.1" },
    "add"
  );
  assert.match(fs.readFileSync(hostsPath, "utf8"), /app\.ldev\.localhost/);

  syncHostsRecordForRecord(
    { hostsPath, targetIp: "127.0.0.1" },
    { domain: "app.ldev.localhost", ip: "127.0.0.1" },
    "delete"
  );
  assert.doesNotMatch(fs.readFileSync(hostsPath, "utf8"), /app\.ldev\.localhost/);
});

test("defaults DNS config to hosts provider", () => {
  assert.deepEqual(normalizeDnsConfig(true), {
    provider: "hosts",
    hosts: {
      targetIp: "127.0.0.1"
    }
  });
});
