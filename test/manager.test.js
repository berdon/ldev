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
    traefikCertPath: path.join(root, "traefik", "certs", "ldev.crt"),
    traefikKeyPath: path.join(root, "traefik", "certs", "ldev.key"),
    pluginConfigPath: path.join(root, "plugins", "config.json"),
    piholeConfigPath: path.join(root, "plugins", "pihole.json"),
    hostSuffix: "ldev.localhost",
    bindHost: "127.0.0.1",
    apiPort: 3377,
    traefikHttpPort: 8080,
    traefikHttpsPort: 443,
    traefikDashboardPort: 8081,
    trustCertificate: false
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
  assert.match(dynamicConfig, /entryPoints:\n        - websecure/);
  assert.match(dynamicConfig, /alpnProtocols:\n        - http\/1\.1/);
  assert.match(dynamicConfig, new RegExp(escapeRegExp(`certFile: ${config.traefikCertPath}`)));
  assert.equal(fs.existsSync(config.traefikCertPath), true);
  assert.equal(fs.existsSync(config.traefikKeyPath), true);
  assert.match(dynamicConfig, /http:\/\/127\.0\.0\.1:65432/);
  const state = JSON.parse(fs.readFileSync(config.statePath, "utf8"));
  assert.equal(state.portReservations["65432"].owner, "demo");
});

test("omits explicit port from route URLs when Traefik uses port 80", async () => {
  const config = { ...testConfig(), traefikHttpPort: 80 };
  const manager = createManager(config);

  const thing = await manager.addThing({
    name: "web",
    targetPort: 65433
  });

  assert.equal(thing.url, "http://web.ldev.localhost");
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

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

test("rejects duplicate target registrations", async () => {
  const config = testConfig();
  const manager = createManager(config);

  await manager.addThing({ name: "first", targetPort: 65431 });
  await assert.rejects(
    () => manager.addThing({ name: "second", targetPort: 65431 }),
    /Target already registered/
  );
});

test("allows explicit aliases for an in-use target", async () => {
  const config = testConfig();
  const manager = createManager(config);

  await manager.addThing({ name: "first", targetPort: 65430 });
  const alias = await manager.addThing({
    name: "first-lan",
    targetPort: 65430,
    host: "10.0.0.20",
    allowInUse: true
  });

  assert.equal(alias.host, "10.0.0.20");
  const dynamicConfig = fs.readFileSync(config.traefikDynamicPath, "utf8");
  assert.match(dynamicConfig, /Host\(`first\.ldev\.localhost`\)/);
  assert.match(dynamicConfig, /Host\(`10\.0\.0\.20`\)/);
  const state = JSON.parse(fs.readFileSync(config.statePath, "utf8"));
  assert.equal(state.portReservations["65430"].owner, "first");
});

test("manual port reservations block duplicate reservations", async () => {
  const config = testConfig();
  const manager = createManager(config);

  await manager.reservePort({ port: 65434, owner: "agent-a", purpose: "dev-server" });
  await assert.rejects(
    () => manager.reservePort({ port: 65434, owner: "agent-b" }),
    /Port already reserved/
  );
});

test("leases and returns generic resources", () => {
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

  const lease = manager.requestResource({
    type: "vonage-number",
    owner: "agent-a",
    purpose: "sms-test"
  });

  assert.equal(lease.resourceId, "+15551230001");
  assert.equal(lease.requestMode, "draw");
  assert.equal(lease.drawStrategy, "first-available");
  assert.equal(lease.owner, "agent-a");
  assert.equal(manager.listResourceTypes()[0].available, 1);
  assert.throws(
    () => manager.requestResource({
      type: "vonage-number",
      id: "+15551230001",
      owner: "agent-b"
    }),
    /already leased/
  );

  const returned = manager.returnResource({ leaseId: lease.id });
  assert.equal(returned.id, lease.id);
  assert.equal(manager.listResourceTypes()[0].available, 2);
});

test("supports explicit draw and specific generic resource requests", () => {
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

  const drawn = manager.requestResource({
    type: "vonage-number",
    mode: "draw",
    owner: "agent-a"
  });
  const specific = manager.requestResource({
    type: "vonage-number",
    mode: "specific",
    id: "+15551230002",
    owner: "agent-b"
  });

  assert.equal(drawn.resourceId, "+15551230001");
  assert.equal(drawn.requestMode, "draw");
  assert.equal(specific.resourceId, "+15551230002");
  assert.equal(specific.requestMode, "specific");
  assert.equal(specific.drawStrategy, "");
});

test("keeps generic resource requests idempotent across manager calls", () => {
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

  const first = manager.requestResource({
    type: "vonage-number",
    mode: "draw",
    requestKey: "agent-a:sms-test",
    owner: "agent-a",
    purpose: "sms-test"
  });
  const repeated = manager.requestResource({
    type: "vonage-number",
    mode: "draw",
    requestKey: "agent-a:sms-test",
    owner: "agent-a",
    purpose: "sms-test"
  });

  assert.equal(repeated.id, first.id);
  assert.equal(repeated.idempotent, true);
  assert.equal(manager.listResourceTypes()[0].available, 1);
});

test("returns generic resources idempotently through manager calls", () => {
  const config = testConfig();
  fs.mkdirSync(path.dirname(config.pluginConfigPath), { recursive: true });
  fs.writeFileSync(
    config.pluginConfigPath,
    JSON.stringify({
      resources: {
        device: {
          items: ["iphone-1"]
        }
      }
    })
  );
  const manager = createManager(config);

  const lease = manager.requestResource({ type: "device", id: "iphone-1", owner: "agent-a" });
  const returned = manager.returnResource({ leaseId: lease.id });
  const repeated = manager.returnResource({ leaseId: lease.id });

  assert.equal(returned.id, lease.id);
  assert.equal(repeated.alreadyReturned, true);
});

test("rejects mismatched generic resource request modes", () => {
  const config = testConfig();
  fs.mkdirSync(path.dirname(config.pluginConfigPath), { recursive: true });
  fs.writeFileSync(
    config.pluginConfigPath,
    JSON.stringify({
      resources: {
        device: {
          items: ["iphone-1"]
        }
      }
    })
  );
  const manager = createManager(config);

  assert.throws(
    () => manager.requestResource({
      type: "device",
      mode: "draw",
      id: "iphone-1",
      owner: "agent-a"
    }),
    /Draw resource requests cannot include/
  );
  assert.throws(
    () => manager.requestResource({
      type: "device",
      mode: "specific",
      owner: "agent-a"
    }),
    /Specific resource requests require/
  );
});

test("enforces generic resource request policies", () => {
  const config = testConfig();
  fs.mkdirSync(path.dirname(config.pluginConfigPath), { recursive: true });
  fs.writeFileSync(
    config.pluginConfigPath,
    JSON.stringify({
      resources: {
        "hardware-lab": {
          requestPolicy: { modes: ["specific"] },
          defaultMode: "specific",
          items: ["bench-1"]
        }
      }
    })
  );
  const manager = createManager(config);

  assert.deepEqual(manager.listResourceTypes()[0].modes, ["specific"]);
  assert.throws(
    () => manager.requestResource({
      type: "hardware-lab",
      mode: "draw",
      owner: "agent-a"
    }),
    /does not allow draw requests/
  );
  const lease = manager.requestResource({
    type: "hardware-lab",
    id: "bench-1",
    owner: "agent-a"
  });
  assert.equal(lease.requestMode, "specific");
});

test("returns generic resources by type and id", () => {
  const config = testConfig();
  fs.mkdirSync(path.dirname(config.pluginConfigPath), { recursive: true });
  fs.writeFileSync(
    config.pluginConfigPath,
    JSON.stringify({
      resources: {
        device: {
          items: [{ id: "iphone-1", value: "iPhone 1" }]
        }
      }
    })
  );
  const manager = createManager(config);

  manager.requestResource({ type: "device", id: "iphone-1", owner: "agent-a" });
  const returned = manager.returnResource({ type: "device", id: "iphone-1" });

  assert.equal(returned.resourceId, "iphone-1");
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

test("rewrites Pi-hole records when update add reports a duplicate", async () => {
  const config = testConfig();
  const logPath = path.join(config.root, "pihole-actions.json");
  const commandPath = path.join(config.root, "pihole-command.js");
  fs.writeFileSync(
    commandPath,
    `const fs = require("node:fs");
const logPath = process.argv[2];
const actions = fs.existsSync(logPath) ? JSON.parse(fs.readFileSync(logPath, "utf8")) : [];
const entry = {
  action: process.env.LDEV_PIHOLE_ACTION,
  domain: process.env.LDEV_PIHOLE_DOMAIN,
  ip: process.env.LDEV_PIHOLE_IP
};
actions.push(entry);
fs.writeFileSync(logPath, JSON.stringify(actions));
if (entry.action === "add" && entry.domain === "dns-demo.ldev.localhost" && actions.filter((item) => item.action === "add" && item.domain === entry.domain).length === 2) {
  console.error("duplicate entry");
  process.exit(1);
}
`
  );
  fs.mkdirSync(path.dirname(config.pluginConfigPath), { recursive: true });
  fs.writeFileSync(
    config.pluginConfigPath,
    JSON.stringify({
      plugins: {
        pihole: {
          enabled: true,
          command: `${process.execPath} ${commandPath} ${logPath}`
        }
      }
    })
  );
  const manager = createManager(config);

  await manager.addThing({ name: "dns-demo", targetPort: 65424 });
  const updated = await manager.updateThing("dns-demo", { targetPort: 65424 });

  assert.equal(updated.url, "http://dns-demo.ldev.localhost:8080");
  assert.deepEqual(JSON.parse(fs.readFileSync(logPath, "utf8")), [
    { action: "add", domain: "dns-demo.ldev.localhost", ip: "127.0.0.1" },
    { action: "add", domain: "dns-demo.ldev.localhost", ip: "127.0.0.1" },
    { action: "delete", domain: "dns-demo.ldev.localhost", ip: "127.0.0.1" },
    { action: "add", domain: "dns-demo.ldev.localhost", ip: "127.0.0.1" }
  ]);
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
