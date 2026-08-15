"use strict";

const { DatabaseSync } = require("node:sqlite");
const path = require("node:path");
const fs = require("node:fs");
const { ensureDirectories } = require("./config");
const { loadLegacyJsonState } = require("./state");
const {
  requestResource: allocateResource,
  returnResource: releaseResource
} = require("./resources");

const SCHEMA_VERSION = 1;

function listActiveLeases(config) {
  return withDatabase(config, (db) => activeLeasesObject(db));
}

function requestLease(config, resourceTypes, input) {
  return withDatabase(config, (db) =>
    immediateTransaction(db, () => {
      const active = activeLeasesObject(db);
      const lease = allocateResource(resourceTypes, active, input);
      if (lease.idempotent) {
        return lease;
      }
      insertLease(db, lease);
      return lease;
    })
  );
}

function returnLease(config, input) {
  return withDatabase(config, (db) =>
    immediateTransaction(db, () => {
      if (!input || (!input.leaseId && !(input.type && (input.id || input.resourceId)))) {
        throw new Error("Expected resource lease id or resource type and id");
      }
      const active = activeLeasesObject(db);
      const released = releaseResource(active, input);
      if (released.alreadyReturned) {
        const previous = findAnyLease(db, input);
        if (previous) {
          return { ...previous, alreadyReturned: true };
        }
        return released;
      }
      db.prepare("UPDATE resource_leases SET returned_at = ? WHERE id = ?")
        .run(new Date().toISOString(), released.id);
      return released;
    })
  );
}

function withDatabase(config, callback) {
  const db = openDatabase(config);
  try {
    return callback(db);
  } finally {
    db.close();
  }
}

function openDatabase(config) {
  ensureDirectories(config);
  const databasePath = resolveDatabasePath(config);
  fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  const db = new DatabaseSync(databasePath);
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("PRAGMA busy_timeout = 5000");
  migrateSchema(db);
  migrateJsonLeases(config, db);
  return db;
}

function resolveDatabasePath(config) {
  return config.databasePath || path.join(config.root, "state.sqlite");
}

function migrateSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS resource_leases (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      resource_id TEXT NOT NULL,
      value_json TEXT NOT NULL,
      owner TEXT NOT NULL,
      purpose TEXT NOT NULL DEFAULT '',
      request_mode TEXT NOT NULL,
      request_key TEXT NOT NULL,
      draw_strategy TEXT NOT NULL DEFAULT '',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      leased_at TEXT NOT NULL,
      returned_at TEXT
    );

    CREATE UNIQUE INDEX IF NOT EXISTS resource_leases_active_resource_idx
      ON resource_leases(type, resource_id)
      WHERE returned_at IS NULL;

    CREATE UNIQUE INDEX IF NOT EXISTS resource_leases_active_request_idx
      ON resource_leases(type, request_key)
      WHERE returned_at IS NULL;
  `);
  db.prepare(`
    INSERT OR IGNORE INTO schema_migrations(version, applied_at)
    VALUES (?, ?)
  `).run(SCHEMA_VERSION, new Date().toISOString());
}

function migrateJsonLeases(config, db) {
  const state = loadLegacyJsonState(config);
  const leases = state.resourceLeases || {};
  const insert = db.prepare(`
    INSERT OR IGNORE INTO resource_leases (
      id,
      type,
      resource_id,
      value_json,
      owner,
      purpose,
      request_mode,
      request_key,
      draw_strategy,
      metadata_json,
      leased_at,
      returned_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
  `);
  immediateTransaction(db, () => {
    for (const lease of Object.values(leases)) {
      if (!lease || !lease.id || !lease.type || !lease.resourceId) {
        continue;
      }
      insert.run(
        lease.id,
        lease.type,
        lease.resourceId,
        JSON.stringify(lease.value === undefined ? lease.resourceId : lease.value),
        lease.owner || "",
        lease.purpose || "",
        lease.requestMode || "specific",
        lease.requestKey || legacyRequestKey(lease),
        lease.drawStrategy || "",
        JSON.stringify(lease.metadata || {}),
        lease.leasedAt || new Date(0).toISOString()
      );
    }
  });
}

function activeLeasesObject(db) {
  const rows = db.prepare(`
    SELECT *
    FROM resource_leases
    WHERE returned_at IS NULL
    ORDER BY leased_at, id
  `).all();
  return Object.fromEntries(rows.map((row) => [row.id, rowToLease(row)]));
}

function findAnyLease(db, input) {
  const row = input.leaseId
    ? db.prepare("SELECT * FROM resource_leases WHERE id = ?").get(input.leaseId)
    : db.prepare(`
      SELECT *
      FROM resource_leases
      WHERE type = ? AND resource_id = ?
      ORDER BY leased_at DESC, id DESC
      LIMIT 1
    `).get(input.type, input.id || input.resourceId);
  return row ? rowToLease(row) : null;
}

function insertLease(db, lease) {
  try {
    db.prepare(`
      INSERT INTO resource_leases (
        id,
        type,
        resource_id,
        value_json,
        owner,
        purpose,
        request_mode,
        request_key,
        draw_strategy,
        metadata_json,
        leased_at,
        returned_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
    `).run(
      lease.id,
      lease.type,
      lease.resourceId,
      JSON.stringify(lease.value === undefined ? lease.resourceId : lease.value),
      lease.owner,
      lease.purpose || "",
      lease.requestMode,
      lease.requestKey,
      lease.drawStrategy || "",
      JSON.stringify(lease.metadata || {}),
      lease.leasedAt
    );
  } catch (error) {
    if (String(error.message || error).includes("UNIQUE constraint failed")) {
      throw new Error("Resource lease conflict; retry the request");
    }
    throw error;
  }
}

function rowToLease(row) {
  return {
    id: row.id,
    type: row.type,
    requestKey: row.request_key,
    requestMode: row.request_mode,
    drawStrategy: row.draw_strategy,
    resourceId: row.resource_id,
    value: parseJson(row.value_json, row.resource_id),
    owner: row.owner,
    purpose: row.purpose,
    metadata: parseJson(row.metadata_json, {}),
    leasedAt: row.leased_at,
    returnedAt: row.returned_at || undefined
  };
}

function immediateTransaction(db, callback) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = callback();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function parseJson(raw, fallback) {
  try {
    return JSON.parse(raw);
  } catch (_error) {
    return fallback;
  }
}

function legacyRequestKey(lease) {
  if (lease.requestMode === "draw") {
    return `legacy-draw:${lease.type}:${lease.owner || ""}:${lease.purpose || ""}`;
  }
  return `legacy-specific:${lease.type}:${lease.resourceId}:${lease.owner || ""}`;
}

module.exports = {
  listActiveLeases,
  openDatabase,
  requestLease,
  resolveDatabasePath,
  returnLease
};
