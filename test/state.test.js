"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadState, saveState } = require("../src/state");

function testConfig() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ldev-state-test-"));
  return {
    root,
    legacyStatePath: path.join(root, "state.json"),
    databasePath: path.join(root, "state.sqlite"),
    serviceEnvPath: path.join(root, "service.env"),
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

test("component: migrates things and port reservations from legacy JSON state", () => {
  const config = testConfig();
  fs.mkdirSync(path.dirname(config.legacyStatePath), { recursive: true });
  fs.writeFileSync(config.legacyStatePath, JSON.stringify({
    schemaVersion: 1,
    things: {
      app: {
        name: "app",
        host: "app.ldev.localhost",
        targetHost: "127.0.0.1",
        targetPort: 5173,
        allowInUse: false,
        url: "http://app.ldev.localhost:8080",
        createdAt: "2026-08-15T00:00:00.000Z",
        updatedAt: "2026-08-15T00:00:00.000Z"
      }
    },
    portReservations: {
      5173: {
        port: 5173,
        host: "127.0.0.1",
        owner: "app",
        purpose: "thing-target",
        updatedAt: "2026-08-15T00:00:00.000Z"
      }
    },
    resourceLeases: {}
  }));

  const state = loadState(config);

  assert.equal(state.things.app.targetPort, 5173);
  assert.equal(state.portReservations["5173"].owner, "app");
  assert.equal(fs.existsSync(config.databasePath), true);
});

test("component: saves things and port reservations to SQLite only", () => {
  const config = testConfig();

  saveState(config, {
    things: {
      app: {
        name: "app",
        host: "app.ldev.localhost",
        targetHost: "127.0.0.1",
        targetPort: 5173,
        allowInUse: false,
        url: "http://app.ldev.localhost:8080",
        createdAt: "2026-08-15T00:00:00.000Z",
        updatedAt: "2026-08-15T00:00:00.000Z"
      }
    },
    portReservations: {
      5173: {
        port: 5173,
        host: "127.0.0.1",
        owner: "app",
        purpose: "thing-target",
        updatedAt: "2026-08-15T00:00:00.000Z"
      }
    }
  });

  assert.equal(fs.existsSync(config.legacyStatePath), false);
  assert.equal(loadState(config).things.app.host, "app.ldev.localhost");
});
