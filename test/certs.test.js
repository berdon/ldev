"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { ensureCertificateTrusted, renderOpenSslConfig } = require("../src/certs");

test("renders a certificate request with wildcard route names", () => {
  const config = renderOpenSslConfig("macstudio.lcl");

  assert.match(config, /CN = \*\.macstudio\.lcl/);
  assert.match(config, /DNS\.1 = localhost/);
  assert.match(config, /DNS\.2 = macstudio\.lcl/);
  assert.match(config, /DNS\.3 = \*\.macstudio\.lcl/);
  assert.match(config, /IP\.1 = 127\.0\.0\.1/);
});

test("allows macOS trust installation to be disabled", () => {
  assert.deepEqual(ensureCertificateTrusted({
    traefikCertPath: "/tmp/ldev-test.crt",
    trustCertificate: false
  }), {
    status: "skipped",
    reason: "LDEV_TRUST_CERT=0"
  });
});
