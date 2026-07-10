"use strict";

const net = require("node:net");

async function isPortAvailable(port, host = "127.0.0.1") {
  await assertValidPort(port);
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.once("listening", () => {
      server.close(() => resolve(true));
    });
    server.listen(port, host);
  });
}

async function assertPortAvailable(port, host = "127.0.0.1") {
  const available = await isPortAvailable(port, host);
  if (!available) {
    throw new Error(`Port ${port} on ${host} is already in use`);
  }
}

function assertValidPort(port) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid port: ${port}`);
  }
}

module.exports = {
  assertPortAvailable,
  assertValidPort,
  isPortAvailable
};
