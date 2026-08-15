"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");

const LDEV_BIN = path.join(__dirname, "..", "bin", "ldev");

function createHome() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ldev-e2e-"));
  fs.mkdirSync(path.join(root, "plugins"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "plugins", "config.json"),
    JSON.stringify({
      resources: {
        "vonage-number": {
          items: ["+15551230001", "+15551230002"]
        }
      }
    })
  );
  return root;
}

function ldevJson(home, args) {
  const output = childProcess.execFileSync(LDEV_BIN, ["--json", ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      LDEV_HOME: home,
      LDEV_TRUST_CERT: "0"
    }
  });
  return JSON.parse(output);
}

test("e2e: CLI resource request and return are idempotent", () => {
  const home = createHome();

  const first = ldevJson(home, [
    "resource",
    "request",
    "vonage-number",
    "--mode",
    "draw",
    "--request-key",
    "agent-a:sms-test",
    "--owner",
    "agent-a",
    "--purpose",
    "sms-test"
  ]);
  const repeated = ldevJson(home, [
    "resource",
    "request",
    "vonage-number",
    "--mode",
    "draw",
    "--request-key",
    "agent-a:sms-test",
    "--owner",
    "agent-a",
    "--purpose",
    "sms-test"
  ]);
  const returned = ldevJson(home, [
    "resource",
    "return",
    "--lease",
    first.resourceLease.id
  ]);
  const returnedAgain = ldevJson(home, [
    "resource",
    "return",
    "--lease",
    first.resourceLease.id
  ]);

  assert.equal(repeated.resourceLease.id, first.resourceLease.id);
  assert.equal(repeated.resourceLease.idempotent, true);
  assert.equal(returned.resourceLease.id, first.resourceLease.id);
  assert.equal(returnedAgain.resourceLease.id, first.resourceLease.id);
  assert.equal(returnedAgain.resourceLease.alreadyReturned, true);
});
