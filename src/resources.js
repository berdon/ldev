"use strict";

function listResourceTypes(resourceTypes, leases) {
  return resourceTypes.map((type) => ({
    type: type.type,
    description: type.description || "",
    modes: allowedModes(type),
    drawStrategy: drawStrategy(type),
    defaultMode: defaultMode(type),
    total: type.items.length,
    available: type.items.filter((item) => !findLease(leases, type.type, item.id)).length,
    leased: type.items.filter((item) => findLease(leases, type.type, item.id)).length
  }));
}

function listResources(resourceTypes, leases, requestedType) {
  return resourceTypes
    .filter((type) => !requestedType || type.type === requestedType)
    .flatMap((type) => type.items.map((item) => ({
      type: type.type,
      id: item.id,
      value: item.value,
      metadata: item.metadata || {},
      lease: findLease(leases, type.type, item.id)
    })));
}

function requestResource(resourceTypes, leases, input) {
  const type = findType(resourceTypes, input.type);
  const requestedId = input.id || input.resourceId;
  const mode = resolveRequestMode(type, input.mode, requestedId);
  const owner = normalizeOwner(input.owner);
  const requestKey = createRequestKey({
    input,
    mode,
    owner,
    requestedId,
    type: type.type
  });
  if (mode === "specific" && !requestedId) {
    throw new Error(`Specific resource requests require --id for type: ${type.type}`);
  }
  if (mode === "draw" && requestedId) {
    throw new Error("Draw resource requests cannot include a specific resource id");
  }
  const repeated = findRequestLease(leases, type.type, requestKey);
  if (repeated && repeated.owner === owner) {
    return { ...repeated, idempotent: true };
  }
  if (repeated) {
    throw new Error(`Resource request key already used: ${requestKey} by ${repeated.owner}`);
  }
  const item = mode === "specific"
    ? type.items.find((candidate) => candidate.id === requestedId)
    : drawResourceItem(type, leases);
  if (!item) {
    throw new Error(mode === "specific"
      ? `Resource not found: ${type.type}/${requestedId}`
      : `No available resources for type: ${type.type}`);
  }
  const existing = findLease(leases, type.type, item.id);
  if (existing) {
    if (existing.owner === owner) {
      return { ...existing, idempotent: true };
    }
    throw new Error(`Resource already leased: ${type.type}/${item.id} by ${existing.owner}`);
  }
  const lease = {
    id: createLeaseId(type.type, item.id),
    type: type.type,
    requestKey,
    requestMode: mode,
    drawStrategy: mode === "draw" ? drawStrategy(type) : "",
    resourceId: item.id,
    value: item.value,
    owner,
    purpose: input.purpose || "",
    metadata: input.metadata && typeof input.metadata === "object" ? input.metadata : {},
    leasedAt: new Date().toISOString()
  };
  leases[lease.id] = lease;
  return lease;
}

function drawResourceItem(type, leases) {
  const available = type.items.filter((candidate) => !findLease(leases, type.type, candidate.id));
  if (drawStrategy(type) === "random") {
    return available[Math.floor(Math.random() * available.length)] || null;
  }
  return available[0] || null;
}

function resolveRequestMode(type, requestedMode, requestedId) {
  const mode = requestedMode || (requestedId ? "specific" : defaultMode(type));
  if (!allowedModes(type).includes(mode)) {
    throw new Error(`Resource type ${type.type} does not allow ${mode} requests`);
  }
  return mode;
}

function allowedModes(type) {
  const modes = type.requestPolicy && Array.isArray(type.requestPolicy.modes)
    ? type.requestPolicy.modes
    : ["draw", "specific"];
  return modes.length ? modes : ["draw", "specific"];
}

function defaultMode(type) {
  return type.defaultMode || (allowedModes(type).includes("draw") ? "draw" : allowedModes(type)[0]);
}

function drawStrategy(type) {
  return type.requestPolicy && type.requestPolicy.drawStrategy
    ? type.requestPolicy.drawStrategy
    : "first-available";
}

function returnResource(leases, input) {
  if (!input || (!input.leaseId && !(input.type && (input.id || input.resourceId)))) {
    throw new Error("Expected resource lease id or resource type and id");
  }
  const lease = input.leaseId
    ? leases[input.leaseId]
    : Object.values(leases).find((candidate) =>
      candidate.type === input.type && candidate.resourceId === (input.id || input.resourceId)
    );
  if (!lease) {
    return {
      id: input.leaseId || "",
      type: input.type || "",
      resourceId: input.id || input.resourceId || "",
      value: "",
      owner: "",
      purpose: "",
      alreadyReturned: true
    };
  }
  delete leases[lease.id];
  return lease;
}

function findType(resourceTypes, typeName) {
  if (!typeName) {
    throw new Error("Expected resource type");
  }
  const type = resourceTypes.find((candidate) => candidate.type === typeName);
  if (!type) {
    throw new Error(`Unknown resource type: ${typeName}`);
  }
  return type;
}

function findLease(leases, type, resourceId) {
  return Object.values(leases).find((lease) =>
    lease.type === type && lease.resourceId === resourceId
  ) || null;
}

function findRequestLease(leases, type, requestKey) {
  return Object.values(leases).find((lease) =>
    lease.type === type && lease.requestKey === requestKey
  ) || null;
}

function createLeaseId(type, resourceId) {
  const nonce = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return `${type}:${resourceId}:${nonce}`.replace(/[^a-zA-Z0-9:_.-]/g, "-");
}

function createRequestKey({ input, mode, owner, requestedId, type }) {
  const explicit = input.requestKey || input.idempotencyKey || input.leaseKey;
  if (explicit) {
    return sanitizeKey(explicit);
  }
  if (mode === "specific") {
    return sanitizeKey(`specific:${type}:${requestedId || ""}:${owner}`);
  }
  return sanitizeKey(`draw:${type}:${owner}:${input.purpose || ""}`);
}

function sanitizeKey(value) {
  const key = String(value).trim();
  if (!key) {
    throw new Error("Expected non-empty resource request key");
  }
  return key.replace(/[^a-zA-Z0-9:_.-]/g, "-");
}

function normalizeOwner(value) {
  if (!value || typeof value !== "string") {
    throw new Error("Expected non-empty resource lease owner");
  }
  return value.trim();
}

module.exports = {
  listResources,
  listResourceTypes,
  requestResource,
  returnResource,
  createRequestKey,
  resolveRequestMode
};
