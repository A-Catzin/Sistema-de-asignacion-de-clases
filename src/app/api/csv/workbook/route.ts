import { NextResponse, type NextRequest } from "next/server";
import { processCatalogWorkbook } from "@/application/csv/catalog-workbook-service";
import { MAX_WORKBOOK_REQUEST_BYTES } from "@/domain/academic/catalog-workbook";
import { checkRequestCsrf, noStoreHeaders } from "@/lib/auth/session-cookie";
import { requireActiveAdmin } from "@/lib/auth/server-scope";

const json = (body: object, status: number) => NextResponse.json(body, { status, headers: noStoreHeaders });

export async function POST(request: NextRequest) {
  if (!checkRequestCsrf(request).ok) return json({ ok: false, error: "Origen no permitido." }, 403);
  const scope = await requireActiveAdmin();
  if (!scope.ok) return json({ ok: false, error: "Solo Administración puede importar un paquete." }, scope.status);
  const reader = request.body?.getReader();
  if (!reader) return json({ ok: false, error: "El paquete está vacío." }, 400);
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  let body: unknown;
  try {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      size += chunk.value.length;
      if (size > MAX_WORKBOOK_REQUEST_BYTES) {
        await reader.cancel();
        return json({ ok: false, error: "La solicitud de importación supera el límite permitido." }, 413);
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    body = JSON.parse(text + decoder.decode());
  } catch {
    return json({ ok: false, error: "No se pudieron leer los datos del paquete." }, 400);
  }
  const result = await processCatalogWorkbook(scope.actor, body);
  return json(result.body, result.status);
}
