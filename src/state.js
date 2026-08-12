"use strict";

const fs = require("node:fs");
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
  ensureDirectories(config);
  if (!fs.existsSync(config.statePath)) {
    return emptyState();
  }
  const raw = fs.readFileSync(config.statePath, "utf8");
  if (!raw.trim()) {
    return emptyState();
  }
  const parsed = JSON.parse(raw);
  return normalizeState(parsed);
}

function saveState(config, state) {
  ensureDirectories(config);
  const next = normalizeState(state);
  next.updatedAt = new Date().toISOString();
  const tempPath = `${config.statePath}.tmp`;
  fs.writeFileSync(tempPath, `${JSON.stringify(next, null, 2)}\n`, {
    mode: 0o600
  });
  fs.renameSync(tempPath, config.statePath);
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

module.exports = {
  emptyState,
  loadState,
  saveState
};
