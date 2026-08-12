"use strict";

const { createHostsProvider } = require("./hosts");
const { createPiholePlugin } = require("../plugins/pihole");

const DNS_PROVIDERS = {
  hosts: ({ config, options }) => createHostsProvider({ config, options }),
  pihole: ({ config, options }) => createPiholePlugin({ config, options })
};

function createDnsPlugin({ config, options }) {
  const dnsConfig = normalizeDnsConfig(options);
  const providerName = dnsConfig.provider || "hosts";
  const createProvider = DNS_PROVIDERS[providerName];
  if (!createProvider) {
    throw new Error(`Unknown DNS provider: ${providerName}`);
  }
  const provider = createProvider({ config, options: dnsConfig[providerName] || dnsConfig });
  return {
    name: `dns:${providerName}`,
    onAdd: provider.onAdd,
    onUpdate: provider.onUpdate,
    onDelete: provider.onDelete
  };
}

function normalizeDnsConfig(options) {
  if (options === true || options === undefined || options === null) {
    return { provider: "hosts", hosts: { targetIp: "127.0.0.1" } };
  }
  return options;
}

module.exports = {
  DNS_PROVIDERS,
  createDnsPlugin,
  normalizeDnsConfig
};
