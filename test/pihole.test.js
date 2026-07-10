"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { buildRequest, recordForThing } = require("../src/plugins/pihole");

test("builds Pi-hole custom DNS add requests", () => {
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

test("builds Pi-hole custom DNS delete requests", () => {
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
