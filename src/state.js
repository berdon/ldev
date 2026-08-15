"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { ensureDirectories } = require("./config");

const CURRENT_SCHEMA = 1;

function emptyState() {
  return {
    schemaVersion: CURRENT_SCHEMA,
    things: {},
    portReservations: {},
    resourceLeases: {},
    updatedAt: new Date(0).toISOString()
  };
}

function loadState(config) {
  return withDatabase(config, (db) => ({
    ...emptyState(),
    things: loadThings(db),
    portReservations: loadPortReservations(db),
    updatedAt: latestUpdatedAt(db)
  }));
}

function saveState(config, state) {
  withDatabase(config, (db) => immediateTransaction(db, () => {
    replaceState(db, state);
  }));
}

function updateState(config, callback) {
  return withDatabase(config, (db) => immediateTransaction(db, () => {
    const state = {
      ...emptyState(),
      things: loadThings(db),
      portReservations: loadPortReservations(db),
      updatedAt: latestUpdatedAt(db)
    };
    const result = callback(state);
    replaceState(db, state);
    return result;
  }));
}

function withDatabase(config, callback) {
  const db = openStateDatabase(config);
  try {
    return callback(db);
  } finally {
    db.close();
  }
}

function openStateDatabase(config) {
  ensureDirectories(config);
  const databasePath = resolveDatabasePath(config);
  fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  const db = new DatabaseSync(databasePath);
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("PRAGMA busy_timeout = 5000");
  migrateSchema(db);
  migrateLegacyJsonState(config, db);
  return db;
}

function resolveDatabasePath(config) {
  return config.databasePath || path.join(config.root, "state.sqlite");
}

function replaceState(db, state) {
  const next = normalizeState(state);
  db.prepare("DELETE FROM things").run();
  db.prepare("DELETE FROM port_reservations").run();

  const insertThing = db.prepare(`
    INSERT INTO things (
      name,
      host,
      target_host,
      target_port,
      allow_in_use,
      url,
      created_at,
      updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const thing of Object.values(next.things)) {
    insertThing.run(
      thing.name,
      thing.host,
      thing.targetHost,
      thing.targetPort,
      thing.allowInUse ? 1 : 0,
      thing.url,
      thing.createdAt || new Date(0).toISOString(),
      thing.updatedAt || new Date().toISOString()
    );
  }

  const insertReservation = db.prepare(`
    INSERT INTO port_reservations (
      port,
      host,
      owner,
      purpose,
      updated_at
    )
    VALUES (?, ?, ?, ?, ?)
  `);
  for (const reservation of Object.values(next.portReservations)) {
    insertReservation.run(
      reservation.port,
      reservation.host,
      reservation.owner,
      reservation.purpose || "manual",
      reservation.updatedAt || new Date().toISOString()
    );
  }
}

function migrateSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS things (
      name TEXT PRIMARY KEY,
      host TEXT NOT NULL UNIQUE,
      target_host TEXT NOT NULL,
      target_port INTEGER NOT NULL,
      allow_in_use INTEGER NOT NULL DEFAULT 0,
      url TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS port_reservations (
      port INTEGER PRIMARY KEY,
      host TEXT NOT NULL,
      owner TEXT NOT NULL,
      purpose TEXT NOT NULL DEFAULT 'manual',
      updated_at TEXT NOT NULL
    );
  `);
  db.prepare(`
    INSERT OR IGNORE INTO schema_migrations(version, applied_at)
    VALUES (?, ?)
  `).run(CURRENT_SCHEMA, new Date().toISOString());
}

function migrateLegacyJsonState(config, db) {
  const legacy = loadLegacyJsonState(config);
  if (!legacy || legacy.__empty) {
    return;
  }
  if (db.prepare("SELECT COUNT(*) AS count FROM things").get().count > 0 ||
      db.prepare("SELECT COUNT(*) AS count FROM port_reservations").get().count > 0) {
    return;
  }
  immediateTransaction(db, () => {
    const insertThing = db.prepare(`
      INSERT OR IGNORE INTO things (
        name,
        host,
        target_host,
        target_port,
        allow_in_use,
        url,
        created_at,
        updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const thing of Object.values(legacy.things || {})) {
      if (!thing || !thing.name) {
        continue;
      }
      insertThing.run(
        thing.name,
        thing.host,
        thing.targetHost,
        thing.targetPort,
        thing.allowInUse ? 1 : 0,
        thing.url,
        thing.createdAt || new Date(0).toISOString(),
        thing.updatedAt || new Date(0).toISOString()
      );
    }

    const insertReservation = db.prepare(`
      INSERT OR IGNORE INTO port_reservations (
        port,
        host,
        owner,
        purpose,
        updated_at
      )
      VALUES (?, ?, ?, ?, ?)
    `);
    for (const reservation of Object.values(legacy.portReservations || {})) {
      if (!reservation || reservation.port === undefined) {
        continue;
      }
      insertReservation.run(
        reservation.port,
        reservation.host || "127.0.0.1",
        reservation.owner || "",
        reservation.purpose || "manual",
        reservation.updatedAt || new Date(0).toISOString()
      );
    }
  });
}

function loadLegacyJsonState(config) {
  const legacyPath = config.legacyStatePath || path.join(config.root, "state.json");
  if (!fs.existsSync(legacyPath)) {
    return { ...emptyState(), __empty: true };
  }
  const raw = fs.readFileSync(legacyPath, "utf8");
  if (!raw.trim()) {
    return { ...emptyState(), __empty: true };
  }
  return normalizeState(JSON.parse(raw));
}

function loadThings(db) {
  const rows = db.prepare(`
    SELECT *
    FROM things
    ORDER BY name
  `).all();
  return Object.fromEntries(rows.map((row) => [row.name, {
    name: row.name,
    host: row.host,
    targetHost: row.target_host,
    targetPort: row.target_port,
    allowInUse: Boolean(row.allow_in_use),
    url: row.url,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }]));
}

function loadPortReservations(db) {
  const rows = db.prepare(`
    SELECT *
    FROM port_reservations
    ORDER BY port
  `).all();
  return Object.fromEntries(rows.map((row) => [String(row.port), {
    port: row.port,
    host: row.host,
    owner: row.owner,
    purpose: row.purpose,
    updatedAt: row.updated_at
  }]));
}

function latestUpdatedAt(db) {
  const row = db.prepare(`
    SELECT MAX(updated_at) AS updated_at FROM (
      SELECT updated_at FROM things
      UNION ALL
      SELECT updated_at FROM port_reservations
    )
  `).get();
  return row && row.updated_at ? row.updated_at : new Date(0).toISOString();
}

function normalizeState(state) {
  return {
    schemaVersion: CURRENT_SCHEMA,
    things: state && state.things && typeof state.things === "object" ? state.things : {},
    portReservations:
      state && state.portReservations && typeof state.portReservations === "object"
        ? state.portReservations
        : {},
    resourceLeases:
      state && state.resourceLeases && typeof state.resourceLeases === "object"
        ? state.resourceLeases
        : {},
    updatedAt:
      state && typeof state.updatedAt === "string"
        ? state.updatedAt
        : new Date(0).toISOString()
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

module.exports = {
  emptyState,
  loadLegacyJsonState,
  loadState,
  openStateDatabase,
  saveState,
  updateState
};
