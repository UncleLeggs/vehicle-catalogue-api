/** Security posture, in one place and mapped to SECURITY.md.
 *
 * F-4  No X-Powered-By (Fastify omits it already; we assert that in tests).
 * F-5  Any cookie we set carries Secure + HttpOnly + SameSite.
 * Positive controls: the strong response headers prod already sends, kept here
 *      so the reference backend is a good citizen by default, not by luck.
 */

import type { FastifyHelmetOptions } from '@fastify/helmet';

export const helmetOptions: FastifyHelmetOptions = {
  // This is a JSON API, not an HTML app, so lock the browser surface down hard.
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      'default-src': ["'none'"],
      'frame-ancestors': ["'none'"], // clickjacking: matches prod CSP
    },
  },
  // HSTS: prod is HSTS-preloaded; mirror it (2 years, subdomains, preload).
  hsts: { maxAge: 63_072_000, includeSubDomains: true, preload: true },
  frameguard: { action: 'deny' },              // X-Frame-Options: DENY
  noSniff: true,                                // X-Content-Type-Options: nosniff
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  // Helmet still defaults X-Powered-By off; we also disable Fastify's below.
};

/** Permissions-Policy isn't a helmet default; set it explicitly to match prod. */
export const PERMISSIONS_POLICY = 'camera=(), microphone=(), geolocation=()';

/** Relaxed CSP for Swagger UI (/docs): it ships its own inline scripts/styles. */
export const DOCS_CSP =
  "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data:";

/** Relaxed CSP for the demo app (/): same-origin assets + fetch to the API.
 *  Still far tighter than a typical SPA -- no third-party origins at all. */
export const UI_CSP =
  "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'self'";

/** Attributes for every Set-Cookie we issue (SECURITY.md F-5). */
export const SECURE_COOKIE = {
  secure: true,
  httpOnly: true,
  sameSite: 'lax' as const,
  path: '/',
};
