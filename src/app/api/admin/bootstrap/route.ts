import { NextResponse, type NextRequest } from "next/server";
import { bootstrapInitialAdmin } from "@/application/users/provisioning";
import { verifyBootstrapToken } from "@/domain/initialization/bootstrap-policy";
import { checkRequestCsrf, noStoreHeaders } from "@/lib/auth/session-cookie";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const csrf = checkRequestCsrf(request);
  if (!csrf.ok) {
    return NextResponse.json(
      { ok: false, reason: csrf.reason, error: "Solicitud rechazada por validación de origen." },
      { status: 403, headers: noStoreHeaders }
    );
  }

  const tokenCheck = verifyBootstrapToken(
    request.headers.get("x-bootstrap-token"),
    process.env.BOOTSTRAP_ADMIN_TOKEN
  );
  if (!tokenCheck.ok) {
    return NextResponse.json(
      {
        ok: false,
        reason: tokenCheck.reason,
        error:
          tokenCheck.reason === "bootstrap-disabled"
            ? "El bootstrap inicial está deshabilitado."
            : "Token de bootstrap inválido."
      },
      { status: 403, headers: noStoreHeaders }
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

  const correlationId = request.headers.get("x-correlation-id") ?? undefined;
  const result = await bootstrapInitialAdmin(body, correlationId);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, reason: result.reason, error: result.error },
      { status: result.status, headers: noStoreHeaders }
    );
  }

  return NextResponse.json(
    { ok: true, user: result.user },
    { status: 201, headers: noStoreHeaders }
  );
}
