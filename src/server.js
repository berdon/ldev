"use strict";

const { createServer } = require("./http");
const { loadServiceEnv, resolveConfig } = require("./config");

async function main() {
  loadServiceEnv();
  const config = resolveConfig();
  const server = createServer(config);
  server.listen(config.apiPort, config.bindHost, () => {
    console.log(`ldev REST API listening on http://${config.bindHost}:${config.apiPort}`);
  });
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error && error.stack ? error.stack : String(error));
    process.exit(1);
  });
}

module.exports = {
  main
};
