"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { formatPretty, helpText, parseGlobalOptions, shellQuote } = require("../src/cli");

test("formats thing lists as a readable table", () => {
  const output = formatPretty(
    {
      things: [
        {
          name: "app",
          url: "http://app.macstudio.lcl:8080",
          targetHost: "127.0.0.1",
          targetPort: 5173
        }
      ]
    },
    "list"
  );

  assert.match(output, /Name\s+Route\s+Target/);
  assert.match(output, /app\s+http:\/\/app\.macstudio\.lcl:8080\s+127\.0\.0\.1:5173/);
});

test("formats empty thing lists clearly", () => {
  assert.equal(formatPretty({ things: [] }, "list"), "No ldev things registered.");
});

test("parses global json flag without passing it to command args", () => {
  assert.deepEqual(parseGlobalOptions(["--json", "list"]), {
    json: true,
    args: ["list"]
  });
});

test("formats resource type lists", () => {
  const output = formatPretty(
    {
      resourceTypes: [
        {
          type: "vonage-number",
          modes: ["draw", "specific"],
          available: 1,
          leased: 1,
          total: 2
        }
      ]
    },
    "resource-types"
  );

  assert.match(output, /Type\s+Modes\s+Available\s+Leased\s+Total/);
  assert.match(output, /vonage-number\s+draw,specific\s+1\s+1\s+2/);
});

test("documents stable resource owner ids", () => {
  const output = helpText();

  assert.match(output, /--owner is required and must be a stable caller id/);
  assert.match(output, /agent id/);
  assert.match(output, /generate one locally, store it, and reuse it/);
});

test("quotes installer paths for shell execution", () => {
  assert.equal(shellQuote("/tmp/ldev install/test"), "'/tmp/ldev install/test'");
  assert.equal(shellQuote("/tmp/ldev's/test"), "'/tmp/ldev'\\''s/test'");
});
