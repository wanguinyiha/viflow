/**
 * Runs before every test file: point the app's db pool at the throwaway
 * test database instead of the dev database. Must be registered via
 * vitest `setupFiles` so it executes before any route/db import.
 */
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
