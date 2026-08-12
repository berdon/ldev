"use strict";

function listResourceTypes(resourceTypes, leases) {
  return resourceTypes.map((type) => ({
    type: type.type,
    description: type.description || "",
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
  const item = requestedId
    ? type.items.find((candidate) => candidate.id === requestedId)
    : type.items.find((candidate) => !findLease(leases, type.type, candidate.id));
  if (!item) {
    throw new Error(requestedId
      ? `Resource not found: ${type.type}/${requestedId}`
      : `No available resources for type: ${type.type}`);
  }
  const existing = findLease(leases, type.type, item.id);
  if (existing) {
    throw new Error(`Resource already leased: ${type.type}/${item.id} by ${existing.owner}`);
  }
  const lease = {
    id: createLeaseId(type.type, item.id),
    type: type.type,
    resourceId: item.id,
    value: item.value,
    owner: normalizeOwner(input.owner),
    purpose: input.purpose || "",
    metadata: input.metadata && typeof input.metadata === "object" ? input.metadata : {},
    leasedAt: new Date().toISOString()
  };
  leases[lease.id] = lease;
  return lease;
}

function returnResource(leases, input) {
  const lease = input.leaseId
    ? leases[input.leaseId]
    : Object.values(leases).find((candidate) =>
      candidate.type === input.type && candidate.resourceId === (input.id || input.resourceId)
    );
  if (!lease) {
    throw new Error("Resource lease not found");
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

function createLeaseId(type, resourceId) {
  const nonce = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return `${type}:${resourceId}:${nonce}`.replace(/[^a-zA-Z0-9:_.-]/g, "-");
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
  returnResource
};
