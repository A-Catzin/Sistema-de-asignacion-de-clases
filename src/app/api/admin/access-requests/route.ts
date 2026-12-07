import { NextResponse, type NextRequest } from "next/server";
import { decideGoogleAccess, listPendingAccessRequests } from "@/application/users/google-access";
import { checkRequestCsrf, noStoreHeaders } from "@/lib/auth/session-cookie";
import { requireActiveAdminModule } from "@/lib/auth/server-scope";

const json = (body: object, status = 200) => NextResponse.json(body, { status, headers: noStoreHeaders });

export async function GET() {
  const admin = await requireActiveAdminModule("admin");
  if (!admin.ok) return json({ ok: false }, admin.status);
  return json({ ok: true, requests: await listPendingAccessRequests(admin.actor) });
}

export async function POST(request: NextRequest) {
  if (!checkRequestCsrf(request).ok) return json({ ok: false }, 403);
  const admin = await requireActiveAdminModule("admin");
  if (!admin.ok) return json({ ok: false }, admin.status);
  const result = await decideGoogleAccess(admin.actor, await request.json().catch(() => null));
  return json(result.body, result.httpStatus);
}
