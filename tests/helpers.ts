import { createSession, SESSION_COOKIE, type SessionUser } from '../src/auth/session.js';
import { loadConfig, type Config } from '../src/config.js';

/** The page's API: everything the tests call. */
export const API = '/ui/web-stack-atlas/api';

/** Signs the test sessions (testConfig sets it). */
export const SESSION_SECRET = 'test-session-secret-0123456789abcdefghijklmnop';

/**
 * Settings for the tests: Supertext sign-in set up (with a Person Service nobody calls; the
 * tests make their sessions with createSession), plus whatever `env` adds.
 */
export function testConfig(env: Record<string, string> = {}): Config {
  return loadConfig({
    OIDC_ISSUER: 'http://127.0.0.1:9/person',
    OIDC_CLIENT_ID: 'Supertext.PluginHealth.Admin.UI',
    SESSION_SECRET,
    ...env,
  });
}

/** What the page sends: the session cookie of a signed-in person and the page's header. */
export function uiHeaders(user: Partial<SessionUser> = {}): Record<string, string> {
  const session = createSession(SESSION_SECRET, { sub: 'ada', name: 'Ada Lovelace', email: 'ada@supertext.com', access: 'admin', superAdmin: true, ...user });
  return { cookie: `${SESSION_COOKIE}=${session.value}`, 'X-Web-Stack-Atlas-UI': '1' };
}

/** A SuperAdmin's headers (may start runs and change lists). */
export const AUTH = uiHeaders();
