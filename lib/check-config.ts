import { databaseUrl } from "@/lib/db/url";

/**
 * Looks at the settings when the server starts, so that a mistake is found
 * then and not by the first visitor at the gate.
 */
type Env = Record<string, string | undefined>;

const missing = (value: string | undefined) => !value || value.startsWith("replace-with");

export function configProblems(env: Env): { fatal: string[]; warnings: string[] } {
  const fatal: string[] = [];
  const warnings: string[] = [];

  if (missing(databaseUrl(env))) fatal.push("DATABASE_URL is not set.");
  if (missing(env.AUTH_SECRET)) fatal.push("AUTH_SECRET is not set.");
  if (env.AUTH_SECRET && env.AUTH_SECRET.length < 32) {
    warnings.push("AUTH_SECRET is short; use at least 32 random characters.");
  }
  if (missing(env.ACCESS_CODE_PRIVATE_KEY) || missing(env.ACCESS_CODE_PUBLIC_KEY)) {
    warnings.push("The ACCESS_CODE keys are not set: guards cannot work offline.");
  }
  if (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASSWORD) {
    warnings.push("SMTP is not set: no emails are sent, and new accounts are not confirmed.");
  }
  if (!env.AUTH_URL?.startsWith("https://")) {
    warnings.push("AUTH_URL is not an https address: cameras and offline use need https.");
  }
  if (env.ALLOW_SEED === "true") {
    warnings.push("ALLOW_SEED is on: an admin can replace all data with demo data.");
  }
  return { fatal, warnings };
}

export function checkConfig(env: Env = process.env) {
  const { fatal, warnings } = configProblems(env);
  for (const warning of warnings) console.warn(`[config] ${warning}`);
  if (fatal.length > 0) throw new Error(`The server cannot start. ${fatal.join(" ")}`);
}
