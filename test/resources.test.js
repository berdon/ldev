"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createRequestKey,
  requestResource,
  returnResource
} = require("../src/resources");

function types() {
  return [
    {
      type: "vonage-number",
      requestPolicy: { modes: ["draw", "specific"], drawStrategy: "first-available" },
      defaultMode: "draw",
      items: [
        { id: "+15551230001", value: "+15551230001", metadata: {} },
        { id: "+15551230002", value: "+15551230002", metadata: {} }
      ]
    }
  ];
}

test("unit: draw requests are idempotent by generated request key", () => {
  const leases = {};

  const first = requestResource(types(), leases, {
    type: "vonage-number",
    mode: "draw",
    owner: "agent-a",
    purpose: "sms-test"
  });
  const repeated = requestResource(types(), leases, {
    type: "vonage-number",
    mode: "draw",
    owner: "agent-a",
    purpose: "sms-test"
  });

  assert.equal(repeated.id, first.id);
  assert.equal(repeated.resourceId, "+15551230001");
  assert.equal(repeated.idempotent, true);
  assert.equal(Object.keys(leases).length, 1);
});

test("unit: explicit request keys allow multiple draws for the same owner", () => {
  const leases = {};

  const first = requestResource(types(), leases, {
    type: "vonage-number",
    mode: "draw",
    requestKey: "agent-a:first",
    owner: "agent-a",
    purpose: "sms-test"
  });
  const second = requestResource(types(), leases, {
    type: "vonage-number",
    mode: "draw",
    requestKey: "agent-a:second",
    owner: "agent-a",
    purpose: "sms-test"
  });

  assert.notEqual(second.id, first.id);
  assert.equal(first.resourceId, "+15551230001");
  assert.equal(second.resourceId, "+15551230002");
  assert.equal(Object.keys(leases).length, 2);
});

test("unit: explicit request keys cannot be reused across owners", () => {
  const leases = {};

  requestResource(types(), leases, {
    type: "vonage-number",
    mode: "draw",
    requestKey: "shared-key",
    owner: "agent-a"
  });

  assert.throws(
    () => requestResource(types(), leases, {
      type: "vonage-number",
      mode: "draw",
      requestKey: "shared-key",
      owner: "agent-b"
    }),
    /request key already used/
  );
});

test("unit: specific requests are idempotent for the same owner and id", () => {
  const leases = {};

  const first = requestResource(types(), leases, {
    type: "vonage-number",
    mode: "specific",
    id: "+15551230002",
    owner: "agent-a"
  });
  const repeated = requestResource(types(), leases, {
    type: "vonage-number",
    mode: "specific",
    id: "+15551230002",
    owner: "agent-a"
  });

  assert.equal(repeated.id, first.id);
  assert.equal(repeated.idempotent, true);
  assert.equal(Object.keys(leases).length, 1);
});

test("unit: specific requests still reject leases owned by another caller", () => {
  const leases = {};

  requestResource(types(), leases, {
    type: "vonage-number",
    mode: "specific",
    id: "+15551230002",
    owner: "agent-a"
  });

  assert.throws(
    () => requestResource(types(), leases, {
      type: "vonage-number",
      mode: "specific",
      id: "+15551230002",
      owner: "agent-b"
    }),
    /already leased/
  );
});

test("unit: returns are idempotent", () => {
  const leases = {};
  const lease = requestResource(types(), leases, {
    type: "vonage-number",
    mode: "draw",
    owner: "agent-a"
  });

  const returned = returnResource(leases, { leaseId: lease.id });
  const repeated = returnResource(leases, { leaseId: lease.id });

  assert.equal(returned.id, lease.id);
  assert.equal(repeated.id, lease.id);
  assert.equal(repeated.alreadyReturned, true);
});

test("unit: request keys are sanitized and non-empty", () => {
  assert.equal(createRequestKey({
    input: { requestKey: "agent a / test" },
    mode: "draw",
    owner: "agent-a",
    requestedId: "",
    type: "vonage-number"
  }), "agent-a---test");
  assert.throws(
    () => createRequestKey({
      input: { requestKey: " " },
      mode: "draw",
      owner: "agent-a",
      requestedId: "",
      type: "vonage-number"
    }),
    /request key/
  );
});
