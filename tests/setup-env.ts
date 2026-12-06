/**
 * Runs before every test file: point the app's db pool at the throwaway
 * test database instead of the dev database. Must be registered via
 * vitest `setupFiles` so it executes before any route/db import.
 */
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

// Fixed test-only Ed25519 keypair so access-code signatures are
// deterministic regardless of the dev .env keys.
process.env.ACCESS_CODE_PRIVATE_KEY =
  "MC4CAQAwBQYDK2VwBCIEIAVEAmlzGpbxP_bUORio7SSlvvX8keeyN9X15R2zZePl";
process.env.ACCESS_CODE_PUBLIC_KEY =
  "3lrDfR1PreetV6bO7CvraG-plMGA3md3swzN2t9V6hI";
