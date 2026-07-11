"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { formatPretty, parseGlobalOptions } = require("../src/cli");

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
