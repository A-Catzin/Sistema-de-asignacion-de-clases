import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requestGoogleAccess } from "@/application/users/google-access";
import { checkRequestCsrf, noStoreHeaders } from "@/lib/auth/session-cookie";

const input = z.object({ idToken: z.string().min(1).max(16000), intent: z.enum(["status", "request"]) });

export async function POST(request: NextRequest) {
  if (!checkRequestCsrf(request).ok) {
    return NextResponse.json({ ok: false }, { status: 403, headers: noStoreHeaders });
  }
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false }, { status: 400, headers: noStoreHeaders });
  }
  const result = await requestGoogleAccess(parsed.data.idToken, parsed.data.intent === "request");
  return NextResponse.json(result.body, { status: result.httpStatus, headers: noStoreHeaders });
}
