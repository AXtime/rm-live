// SPDX-License-Identifier: AGPL-3.0-only
// Properties our middleware adds to Express requests.
import 'express-serve-static-core';

declare module 'express-serve-static-core' {
  interface Request {
    /** Set by `tenantFromHost` (server/src/tenant/host.js). */
    tenant?: import('../tenant/host.js').Tenant;
  }
}
