"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const { createManager } = require("../src/manager");

function testConfig() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ldev-test-"));
  return {
    root,
    statePath: path.join(root, "state.json"),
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

test("adds a thing, reserves its port, and renders Traefik config", async () => {
  const config = testConfig();
  const manager = createManager(config);

  const thing = await manager.addThing({
    name: "demo",
    targetPort: 65432
  });

  assert.equal(thing.host, "demo.ldev.localhost");
  assert.equal(thing.url, "http://demo.ldev.localhost:8080");
  assert.deepEqual(manager.listThings().map((item) => item.name), ["demo"]);
  const dynamicConfig = fs.readFileSync(config.traefikDynamicPath, "utf8");
  assert.match(dynamicConfig, /Host\(`demo\.ldev\.localhost`\)/);
  assert.match(dynamicConfig, /http:\/\/127\.0\.0\.1:65432/);
  const state = JSON.parse(fs.readFileSync(config.statePath, "utf8"));
  assert.equal(state.portReservations["65432"].owner, "demo");
});

test("render returns direct Traefik runtime paths without compose artifacts", () => {
  const config = testConfig();
  const manager = createManager(config);

  const rendered = manager.render();

  assert.equal(rendered.traefikStaticPath, config.traefikStaticPath);
  assert.equal(rendered.traefikDynamicPath, config.traefikDynamicPath);
  assert.equal(rendered.pidPath, config.pidPath);
  assert.equal(rendered.logPath, config.traefikLogPath);
  assert.deepEqual(Object.keys(rendered).sort(), [
    "logPath",
    "pidPath",
    "traefikDynamicPath",
    "traefikStaticPath"
  ]);
});

test("rejects duplicate target registrations", async () => {
  const config = testConfig();
  const manager = createManager(config);

  await manager.addThing({ name: "first", targetPort: 65431 });
  await assert.rejects(
    () => manager.addThing({ name: "second", targetPort: 65431 }),
    /Target already registered/
  );
});

test("manual port reservations block duplicate reservations", async () => {
  const config = testConfig();
  const manager = createManager(config);

  await manager.reservePort({ port: 65430, owner: "agent-a", purpose: "dev-server" });
  await assert.rejects(
    () => manager.reservePort({ port: 65430, owner: "agent-b" }),
    /Port already reserved/
  );
});

test("removing a thing releases its owned reservation", async () => {
  const config = testConfig();
  const manager = createManager(config);

  await manager.addThing({ name: "gone", targetPort: 65429 });
  await manager.removeThing("gone");
  const state = JSON.parse(fs.readFileSync(config.statePath, "utf8"));
  assert.equal(state.things.gone, undefined);
  assert.equal(state.portReservations["65429"], undefined);
});

test("updates a thing, moves its reservation, and renders Traefik config", async () => {
  const config = testConfig();
  const manager = createManager(config);

  await manager.addThing({ name: "demo", targetPort: 65428 });
  const thing = await manager.updateThing("demo", {
    targetPort: 65427,
    host: "demo-alt.ldev.localhost"
  });

  assert.equal(thing.host, "demo-alt.ldev.localhost");
  assert.equal(thing.targetPort, 65427);
  const state = JSON.parse(fs.readFileSync(config.statePath, "utf8"));
  assert.equal(state.portReservations["65428"], undefined);
  assert.equal(state.portReservations["65427"].owner, "demo");
  const dynamicConfig = fs.readFileSync(config.traefikDynamicPath, "utf8");
  assert.match(dynamicConfig, /Host\(`demo-alt\.ldev\.localhost`\)/);
  assert.match(dynamicConfig, /http:\/\/127\.0\.0\.1:65427/);
});

test("runs enabled Pi-hole plugin hooks in dry-run mode", async () => {
  const config = testConfig();
  fs.mkdirSync(path.dirname(config.pluginConfigPath), { recursive: true });
  fs.writeFileSync(
    config.pluginConfigPath,
    JSON.stringify({ plugins: { pihole: { enabled: true, dryRun: true } } })
  );
  const manager = createManager(config);

  await manager.addThing({ name: "dns-demo", targetPort: 65426 });
  await manager.updateThing("dns-demo", { host: "dns-alt.ldev.localhost" });
  await manager.removeThing("dns-demo");

  const state = JSON.parse(fs.readFileSync(config.statePath, "utf8"));
  assert.equal(state.things["dns-demo"], undefined);
});

test("rolls back state when a plugin hook fails", async () => {
  const config = testConfig();
  fs.mkdirSync(path.dirname(config.pluginConfigPath), { recursive: true });
  fs.writeFileSync(
    config.pluginConfigPath,
    JSON.stringify({ plugins: { pihole: { enabled: true } } })
  );
  const manager = createManager(config);

  await assert.rejects(
    () => manager.addThing({ name: "bad-dns", targetPort: 65425 }),
    /Plugin hook onAdd failed; ldev state was rolled back/
  );
  const state = JSON.parse(fs.readFileSync(config.statePath, "utf8"));
  assert.equal(state.things["bad-dns"], undefined);
  assert.equal(state.portReservations["65425"], undefined);
});
