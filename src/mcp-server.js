"use strict";

const readline = require("node:readline");
const { createManager } = require("./manager");
const { loadServiceEnv, resolveConfig } = require("./config");

const TOOLS = [
  {
    name: "ldev_list_things",
    description: "List all ldev reverse-proxied local things.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "ldev_add_thing",
    description: "Register a local thing and render Traefik routing.",
    inputSchema: {
      type: "object",
      required: ["name", "targetPort"],
      properties: {
        name: { type: "string" },
        targetPort: { type: "integer" },
        targetHost: { type: "string" },
        host: { type: "string" },
        allowInUse: { type: "boolean" }
      }
    }
  },
  {
    name: "ldev_remove_thing",
    description: "Remove a registered thing and release its target port reservation.",
    inputSchema: {
      type: "object",
      required: ["name"],
      properties: { name: { type: "string" } }
    }
  },
  {
    name: "ldev_update_thing",
    description: "Update a registered thing and run update lifecycle hooks.",
    inputSchema: {
      type: "object",
      required: ["name"],
      properties: {
        name: { type: "string" },
        targetPort: { type: "integer" },
        targetHost: { type: "string" },
        host: { type: "string" },
        allowInUse: { type: "boolean" }
      }
    }
  },
  {
    name: "ldev_reserve_port",
    description: "Reserve a local port without creating a reverse proxy route.",
    inputSchema: {
      type: "object",
      required: ["port", "owner"],
      properties: {
        port: { type: "integer" },
        owner: { type: "string" },
        host: { type: "string" },
        purpose: { type: "string" }
      }
    }
  },
  {
    name: "ldev_release_port",
    description: "Release a manually reserved local port.",
    inputSchema: {
      type: "object",
      required: ["port"],
      properties: { port: { type: "integer" } }
    }
  },
  {
    name: "ldev_list_resource_types",
    description: "List generic ldev resource pools and availability.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "ldev_list_resources",
    description: "List generic ldev resources and active leases.",
    inputSchema: {
      type: "object",
      properties: {
        type: { type: "string" }
      }
    }
  },
  {
    name: "ldev_request_resource",
    description: "Lease an available generic resource.",
    inputSchema: {
      type: "object",
      required: ["type", "owner"],
      properties: {
        type: { type: "string" },
        id: { type: "string" },
        mode: { type: "string", enum: ["draw", "specific"] },
        requestKey: { type: "string" },
        idempotencyKey: { type: "string" },
        owner: { type: "string" },
        purpose: { type: "string" }
      }
    }
  },
  {
    name: "ldev_return_resource",
    description: "Return a leased generic resource.",
    inputSchema: {
      type: "object",
      properties: {
        leaseId: { type: "string" },
        type: { type: "string" },
        id: { type: "string" }
      }
    }
  },
  {
    name: "ldev_render_traefik",
    description: "Regenerate Traefik static and dynamic configuration files.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "ldev_init_plugin_config",
    description: "Create default plugin and Pi-hole plugin configuration files.",
    inputSchema: { type: "object", properties: {} }
  }
];

async function main() {
  loadServiceEnv();
  const manager = createManager(resolveConfig());
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", async (line) => {
    if (!line.trim()) {
      return;
    }
    try {
      const request = JSON.parse(line);
      const result = await handleRequest(manager, request);
      process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: request.id, result })}\n`);
    } catch (error) {
      process.stdout.write(
        `${JSON.stringify({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32000, message: error.message || String(error) }
        })}\n`
      );
    }
  });
}

async function handleRequest(manager, request) {
  if (request.method === "initialize") {
    return {
      protocolVersion: "2024-11-05",
      capabilities: { tools: {} },
      serverInfo: { name: "ldev", version: "0.1.10" }
    };
  }
  if (request.method === "tools/list") {
    return { tools: TOOLS };
  }
  if (request.method === "tools/call") {
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(await callTool(manager, request.params.name, request.params.arguments || {}), null, 2)
        }
      ]
    };
  }
  return {};
}

async function callTool(manager, name, args) {
  switch (name) {
    case "ldev_list_things":
      return { things: manager.listThings() };
    case "ldev_add_thing":
      return { thing: await manager.addThing(args) };
    case "ldev_update_thing":
      return { thing: await manager.updateThing(args.name, args) };
    case "ldev_remove_thing":
      return { thing: await manager.removeThing(args.name) };
    case "ldev_reserve_port":
      return { reservation: await manager.reservePort(args) };
    case "ldev_release_port":
      return { reservation: manager.releasePort(args.port) };
    case "ldev_list_resource_types":
      return { resourceTypes: manager.listResourceTypes() };
    case "ldev_list_resources":
      return { resources: manager.listResources(args) };
    case "ldev_request_resource":
      return { resourceLease: manager.requestResource(args) };
    case "ldev_return_resource":
      return { resourceLease: manager.returnResource(args) };
    case "ldev_render_traefik":
      return manager.render();
    case "ldev_init_plugin_config":
      return manager.initPluginConfig();
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error && error.stack ? error.stack : String(error));
    process.exit(1);
  });
}

module.exports = {
  TOOLS,
  callTool,
  handleRequest,
  main
};
