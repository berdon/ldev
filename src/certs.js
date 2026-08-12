"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function ensureSelfSignedCertificate(config) {
  let created = false;
  if (!fs.existsSync(config.traefikCertPath) || !fs.existsSync(config.traefikKeyPath)) {
    createSelfSignedCertificate(config);
    created = true;
  }
  const trust = ensureCertificateTrusted(config);
  return {
    certPath: config.traefikCertPath,
    keyPath: config.traefikKeyPath,
    created,
    trust
  };
}

function createSelfSignedCertificate(config) {
  fs.mkdirSync(path.dirname(config.traefikCertPath), { recursive: true });
  fs.mkdirSync(path.dirname(config.traefikKeyPath), { recursive: true });

  const opensslConfigPath = path.join(
    os.tmpdir(),
    `ldev-openssl-${process.pid}-${Date.now()}.cnf`
  );
  fs.writeFileSync(opensslConfigPath, renderOpenSslConfig(config.hostSuffix));
  try {
    const result = childProcess.spawnSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-sha256",
        "-days",
        "825",
        "-nodes",
        "-keyout",
        config.traefikKeyPath,
        "-out",
        config.traefikCertPath,
        "-config",
        opensslConfigPath,
        "-extensions",
        "v3_req"
      ],
      { encoding: "utf8" }
    );
    if (result.status !== 0) {
      throw new Error(`openssl failed: ${result.stderr || result.stdout || `exit ${result.status}`}`);
    }
    fs.chmodSync(config.traefikKeyPath, 0o600);
  } finally {
    fs.rmSync(opensslConfigPath, { force: true });
  }
}

function ensureCertificateTrusted(config) {
  if (process.platform !== "darwin") {
    return {
      status: "skipped",
      reason: "trust-store install is only automated on macOS"
    };
  }
  if (config.trustCertificate === false || process.env.LDEV_TRUST_CERT === "0") {
    return {
      status: "skipped",
      reason: "LDEV_TRUST_CERT=0"
    };
  }
  const trusted = isCertificateTrusted(config.traefikCertPath);
  if (trusted) {
    return { status: "trusted", created: false };
  }
  const keychainPath =
    process.env.LDEV_TRUST_KEYCHAIN ||
    (typeof process.getuid === "function" && process.getuid() === 0
      ? "/Library/Keychains/System.keychain"
      : "") ||
    path.join(os.homedir(), "Library", "Keychains", "login.keychain-db");
  const result = childProcess.spawnSync(
    "security",
    [
      "add-trusted-cert",
      "-d",
      "-r",
      "trustRoot",
      "-p",
      "ssl",
      "-k",
      keychainPath,
      config.traefikCertPath
    ],
    { encoding: "utf8", timeout: 15000 }
  );
  if (result.status !== 0) {
    return {
      status: "failed",
      keychainPath,
      reason: result.error && result.error.code === "ETIMEDOUT"
        ? "security add-trusted-cert timed out waiting for macOS authorization"
        : result.stderr || result.stdout || `security exited ${result.status}`
    };
  }
  return { status: "trusted", created: true, keychainPath };
}

function isCertificateTrusted(certPath) {
  const result = childProcess.spawnSync(
    "security",
    ["verify-cert", "-c", certPath, "-p", "ssl"],
    { encoding: "utf8" }
  );
  return result.status === 0;
}

function renderOpenSslConfig(hostSuffix) {
  return [
    "[req]",
    "prompt = no",
    "distinguished_name = dn",
    "req_extensions = v3_req",
    "",
    "[dn]",
    `CN = *.${hostSuffix}`,
    "",
    "[v3_req]",
    "basicConstraints = CA:FALSE",
    "keyUsage = digitalSignature, keyEncipherment",
    "extendedKeyUsage = serverAuth",
    "subjectAltName = @alt_names",
    "",
    "[alt_names]",
    "DNS.1 = localhost",
    `DNS.2 = ${hostSuffix}`,
    `DNS.3 = *.${hostSuffix}`,
    "IP.1 = 127.0.0.1",
    ""
  ].join("\n");
}

module.exports = {
  createSelfSignedCertificate,
  ensureCertificateTrusted,
  ensureSelfSignedCertificate,
  isCertificateTrusted,
  renderOpenSslConfig
};
