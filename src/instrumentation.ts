import type { Instrumentation } from "next";
import { buildRequestErrorEntry, writeLog } from "@/infrastructure/observability/logger";

// Reports every server error captured by Next.js as one structured Cloud Logging entry.
export async function onRequestError(
  ...[error, request, context]: Parameters<Instrumentation.onRequestError>
): Promise<void> {
  writeLog(buildRequestErrorEntry(error, request, context));
}
