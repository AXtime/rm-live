// SPDX-License-Identifier: AGPL-3.0-only
import tls from 'node:tls';

/**
 * When the certificate a host serves on port 443 expires.
 * @param {string} host
 * @param {{ port?: number, timeoutMs?: number }} [options]
 * @returns {Promise<Date>}
 */
export function certificateExpiry(host, { port = 443, timeoutMs = 10_000 } = {}) {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host, port, servername: host }, () => {
      const cert = socket.getPeerCertificate();
      socket.end();
      if (!cert?.valid_to) reject(new Error(`${host} sent no certificate`));
      else resolve(new Date(cert.valid_to));
    });
    socket.setTimeout(timeoutMs, () => socket.destroy(new Error(`${host} did not answer`)));
    socket.on('error', reject);
  });
}
