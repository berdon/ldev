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

function ldevJsonAsync(home, args) {
  return new Promise((resolve, reject) => {
    childProcess.execFile(LDEV_BIN, ["--json", ...args], {
      encoding: "utf8",
      env: {
        ...process.env,
        LDEV_HOME: home,
        LDEV_TRUST_CERT: "0"
      }
    }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(stderr || stdout || error.message));
        return;
      }
      resolve(JSON.parse(stdout));
    });
  });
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

test("e2e: concurrent CLI resource draws serialize through SQLite", async () => {
  const home = createHome();

  const [first, second] = await Promise.all([
    ldevJsonAsync(home, [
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
    ]),
    ldevJsonAsync(home, [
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
    ])
  ]);
  const types = ldevJson(home, ["resource", "types"]);

  assert.equal(first.resourceLease.id, second.resourceLease.id);
  assert.equal(types.resourceTypes[0].leased, 1);
  assert.equal(types.resourceTypes[0].available, 1);
});

test("e2e: thing registration writes SQLite state without state.json", () => {
  const home = createHome();

  const added = ldevJson(home, [
    "thing",
    "add",
    "app",
    "--port",
    "65421"
  ]);

  assert.equal(added.thing.name, "app");
  assert.equal(fs.existsSync(path.join(home, "state.sqlite")), true);
  assert.equal(fs.existsSync(path.join(home, "state.json")), false);
});
