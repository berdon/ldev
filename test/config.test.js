"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadServiceEnv, parseEnvLine, resolveConfig } = require("../src/config");

test("loads service env values from the ldev home directory", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ldev-env-test-"));
  fs.writeFileSync(
    path.join(root, "service.env"),
    [
      "# ldev service settings",
      "LDEV_HOST_SUFFIX=macstudio.lcl",
      "export LDEV_TRAEFIK_HTTP_PORT=18080",
      "export LDEV_TRAEFIK_HTTPS_PORT=18443",
      "LDEV_BIND_HOST='127.0.0.1'",
      ""
    ].join("\n")
  );
  const env = { LDEV_HOME: root };

  const loaded = loadServiceEnv(env);
  const config = resolveConfig(env);

  assert.equal(loaded.loaded, true);
  assert.deepEqual(loaded.values.sort(), [
    "LDEV_BIND_HOST",
    "LDEV_HOST_SUFFIX",
    "LDEV_TRAEFIK_HTTPS_PORT",
    "LDEV_TRAEFIK_HTTP_PORT"
  ]);
  assert.equal(config.hostSuffix, "macstudio.lcl");
  assert.equal(config.traefikHttpPort, 18080);
  assert.equal(config.traefikHttpsPort, 18443);
  assert.equal(config.bindHost, "127.0.0.1");
});

test("does not override explicit environment values", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ldev-env-test-"));
  fs.writeFileSync(path.join(root, "service.env"), "LDEV_HOST_SUFFIX=file.example\n");
  const env = { LDEV_HOME: root, LDEV_HOST_SUFFIX: "explicit.example" };

  const loaded = loadServiceEnv(env);

  assert.equal(env.LDEV_HOST_SUFFIX, "explicit.example");
  assert.deepEqual(loaded.values, []);
});

test("parses quoted service env values", () => {
  assert.deepEqual(parseEnvLine('LDEV_HOST_SUFFIX="macstudio.lcl"', 1, "test.env"), {
    key: "LDEV_HOST_SUFFIX",
    value: "macstudio.lcl"
  });
  assert.deepEqual(parseEnvLine("export LDEV_BIND_HOST='127.0.0.1'", 1, "test.env"), {
    key: "LDEV_BIND_HOST",
    value: "127.0.0.1"
  });
});
