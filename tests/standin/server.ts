import { startOidcStandIn } from './oidc.js';
import { startScanStandIn } from './scan.js';

/**
 * The stand-ins on their own (`npm run standin`), for running the built service locally:
 * the scan stand-in (Tranco, Common Crawl, Zefix, crt.sh, DNS over HTTPS, the integrations page
 * and fake websites; port STANDIN_SCAN_PORT, default random; set SCAN_BASE_URL_FOR_TESTS to it and
 * SCAN_DNS=doh) and the Person Service stand-in for the Supertext sign-in (port STANDIN_OIDC_PORT;
 * OIDC_ISSUER=http://127.0.0.1:<port>/person). See docs/DEVELOPER.md → Local development.
 */
const scanStandIn = await startScanStandIn({ port: Number(process.env.STANDIN_SCAN_PORT ?? 0) || 0 });
// STANDIN_OIDC_AUTO=ada (or sue, max) signs that person in without the page (smoke test).
const oidcStandIn = await startOidcStandIn({
  port: Number(process.env.STANDIN_OIDC_PORT ?? 0) || 0,
  auto: ['ada', 'max', 'sue'].includes(process.env.STANDIN_OIDC_AUTO ?? '') ? (process.env.STANDIN_OIDC_AUTO as 'ada' | 'max' | 'sue') : null,
});
console.log(`Scan stand-in on ${scanStandIn.url}`);
console.log(`Person Service (OIDC) stand-in: issuer ${oidcStandIn.issuer}`);
const stop = () => void Promise.all([scanStandIn.close(), oidcStandIn.close()]).then(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
