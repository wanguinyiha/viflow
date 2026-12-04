import { createBrowserClient } from "@supabase/ssr";

/**
 * Legacy browser client kept only so pages not yet migrated off Supabase
 * (Stage 0.7) still compile and render. No Supabase backend exists anymore —
 * queries fail at runtime until each page is converted to fetch our API routes.
 * Delete this file in Stage 0.10 together with its importers.
 */
let client: ReturnType<typeof createBrowserClient> | null = null;

function getSupabase() {
  if (!client) {
    client = createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321",
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "local-dev-anon"
    );
  }
  return client;
}

export const supabase = getSupabase();
