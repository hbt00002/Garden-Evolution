// The local test server's secrets. They only exist for the throwaway test
// database (see serve.mjs); production's are kept in Cloudflare and never here.
export const E2E_SESSION_SECRET = "e2e-session-secret-0123456789abcdef";
export const E2E_RATE_LIMIT_SALT = "e2e-rate-limit-salt-0123456789abcd";
