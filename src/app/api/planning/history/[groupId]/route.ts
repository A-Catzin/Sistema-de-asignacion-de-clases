import { NextResponse, type NextRequest } from "next/server";
import { readDeletedGroupHistory } from "@/application/groups/planning-service";
import { getCurrentActorScope } from "@/lib/auth/server-scope";
import { noStoreHeaders } from "@/lib/auth/session-cookie";

export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, context: { params: Promise<{ groupId: string }> }) {
  const scope = await getCurrentActorScope();
  if (!scope.ok) return NextResponse.json({ ok: false, reason: scope.reason }, { status: scope.status, headers: noStoreHeaders });
  const result = await readDeletedGroupHistory(scope.actor, (await context.params).groupId);
  return NextResponse.json(result.body, { status: result.status, headers: noStoreHeaders });
}
