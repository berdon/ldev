"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { warnIfCertificateTrustFailed } = require("../src/traefik");

test("prints a warning when trust-store installation fails", (context) => {
  let output = "";
  context.mock.method(process.stderr, "write", (value) => {
    output += value;
    return true;
  });

  warnIfCertificateTrustFailed({
    trust: {
      status: "failed",
      reason: "authorization denied"
    }
  });

  assert.match(output, /could not be added to the macOS trust store/);
  assert.match(output, /authorization denied/);
});
