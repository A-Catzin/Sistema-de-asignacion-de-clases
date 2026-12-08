import "server-only";

import { NextResponse } from "next/server";
import { getAdminAuth, getAdminFirestore } from "@/infrastructure/firebase/admin";
import { writeLog } from "@/infrastructure/observability/logger";
import { createReadinessChecker } from "@/infrastructure/observability/readiness";

export const dynamic = "force-dynamic";

// Readiness: confirms the server can reach Firestore and Firebase Auth.
// `/api/health` stays the liveness check (the process answers).
const checkReadiness = createReadinessChecker({
  probes: {
    // One document read at most; results are cached for 30 s.
    firestore: () => getAdminFirestore().collection("systemBootstrap").limit(1).get(),
    auth: () => getAdminAuth().listUsers(1)
  },
  log: writeLog
});

export async function GET() {
  const result = await checkReadiness();
  return NextResponse.json(result.body, {
    status: result.httpStatus,
    headers: {
      "Cache-Control": "no-store"
    }
  });
}
