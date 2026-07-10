"use strict";

const http = require("node:http");
const { createManager } = require("./manager");
const { resolveConfig } = require("./config");

function createServer(config = resolveConfig()) {
  const manager = createManager(config);
  return http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
      const body = await readJson(request);
      const result = await route(manager, request.method, url, body);
      sendJson(response, 200, result);
    } catch (error) {
      sendJson(response, error.statusCode || 400, {
        error: {
          message: error.message || String(error)
        }
      });
    }
  });
}

async function route(manager, method, url, body) {
  if (method === "GET" && url.pathname === "/health") {
    return { ok: true };
  }
  if (method === "GET" && url.pathname === "/api/things") {
    return { things: manager.listThings() };
  }
  if (method === "GET" && url.pathname.startsWith("/api/things/")) {
    const thing = manager.getThing(decodeURIComponent(url.pathname.slice("/api/things/".length)));
    if (!thing) {
      const error = new Error("Thing not found");
      error.statusCode = 404;
      throw error;
    }
    return { thing };
  }
  if (method === "POST" && url.pathname === "/api/things") {
    return { thing: await manager.addThing(body || {}) };
  }
  if (method === "PATCH" && url.pathname.startsWith("/api/things/")) {
    return {
      thing: await manager.updateThing(
        decodeURIComponent(url.pathname.slice("/api/things/".length)),
        body || {}
      )
    };
  }
  if (method === "DELETE" && url.pathname.startsWith("/api/things/")) {
    return {
      thing: await manager.removeThing(decodeURIComponent(url.pathname.slice("/api/things/".length)))
    };
  }
  if (method === "POST" && url.pathname === "/api/ports/reservations") {
    return { reservation: await manager.reservePort(body || {}) };
  }
  if (method === "DELETE" && url.pathname.startsWith("/api/ports/reservations/")) {
    return {
      reservation: manager.releasePort(
        decodeURIComponent(url.pathname.slice("/api/ports/reservations/".length))
      )
    };
  }
  if (method === "POST" && url.pathname === "/api/traefik/render") {
    return manager.render();
  }
  if (method === "POST" && url.pathname === "/api/traefik/up") {
    return manager.traefikUp();
  }
  if (method === "POST" && url.pathname === "/api/traefik/down") {
    return manager.traefikDown();
  }
  if (method === "POST" && url.pathname === "/api/plugins/init") {
    return manager.initPluginConfig();
  }
  const error = new Error("Not found");
  error.statusCode = 404;
  throw error;
}

function readJson(request) {
  if (!["POST", "PUT", "PATCH"].includes(request.method)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve, reject) => {
    let raw = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 1024) {
        reject(new Error("Request body too large"));
        request.destroy();
      }
    });
    request.on("end", () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (error) {
        reject(new Error(`Invalid JSON: ${error.message}`));
      }
    });
    request.on("error", reject);
  });
}

function sendJson(response, status, payload) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8"
  });
  response.end(`${JSON.stringify(payload, null, 2)}\n`);
}

module.exports = {
  createServer,
  route
};
