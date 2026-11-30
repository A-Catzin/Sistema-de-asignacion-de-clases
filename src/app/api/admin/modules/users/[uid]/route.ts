import { NextResponse, type NextRequest } from "next/server";
import { updateUserModuleOverrides } from "@/application/users/module-access-service";
import { requireActiveSuperAdmin } from "@/lib/auth/server-scope";
import { checkRequestCsrf, noStoreHeaders } from "@/lib/auth/session-cookie";

export const dynamic = "force-dynamic";

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ uid: string }> }
) {
  const csrf = checkRequestCsrf(request);
  if (!csrf.ok) {
    return NextResponse.json(
      { ok: false, reason: csrf.reason, error: "Solicitud rechazada por validación de origen." },
      { status: 403, headers: noStoreHeaders }
    );
  }

  const superAdmin = await requireActiveSuperAdmin();
  if (!superAdmin.ok) {
    return NextResponse.json(
      { ok: false, reason: superAdmin.reason, error: "No autorizado." },
      { status: superAdmin.status, headers: noStoreHeaders }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Solicitud inválida." },
      { status: 400, headers: noStoreHeaders }
    );
  }

  const { uid } = await context.params;
  const correlationId = request.headers.get("x-correlation-id") ?? undefined;
  const result = await updateUserModuleOverrides(superAdmin.actor, uid, body, correlationId);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, reason: result.reason, error: result.error },
      { status: result.status, headers: noStoreHeaders }
    );
  }

  return NextResponse.json(
    { ok: true, uid: result.uid, moduleOverrides: result.moduleOverrides },
    { status: 200, headers: noStoreHeaders }
  );
}
