/**
 * The public address of the app, for links in emails. Read from a copy of the
 * environment, because Next.js would otherwise fix the value during the build.
 */
export function appUrl(env: Record<string, string | undefined> = process.env): string {
  return (env.NEXT_PUBLIC_APP_URL || env.AUTH_URL || "http://localhost:3000").replace(/\/+$/, "");
}
