import type { NextRequest } from "next/server";
import { handlers } from "@/auth";
import { limitByAddress } from "@/lib/limit-by-address";

export const { GET } = handlers;

export async function POST(request: NextRequest) {
  if (request.nextUrl.pathname.endsWith("/callback/credentials")) {
    const refusal = await limitByAddress(request, "login");
    if (refusal) return refusal;
  }
  return handlers.POST(request);
}
