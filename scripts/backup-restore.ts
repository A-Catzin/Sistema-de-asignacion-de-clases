import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { getApps, initializeApp } from "firebase-admin/app";
import { GeoPoint, Timestamp, getFirestore, type Firestore } from "firebase-admin/firestore";
import {
  assertRestoreSafety,
  buildBackupBundle,
  deserializeFirestoreValue,
  verifyBackupBundle,
  type BackupBundle
} from "../src/domain/recovery/backup-bundle.ts";

const BATCH_LIMIT = 400;

interface CliArgs {
  command: string;
  flags: Record<string, string | boolean>;
}

function parseArgs(argv: string[]): CliArgs {
  const [command = "", ...rest] = argv;
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < rest.length; i += 1) {
    const token = rest[i];
    if (!token.startsWith("--")) continue;
    const eqIndex = token.indexOf("=");
    if (eqIndex !== -1) {
      flags[token.slice(2, eqIndex)] = token.slice(eqIndex + 1);
    } else {
      const key = token.slice(2);
      const next = rest[i + 1];
      if (next && !next.startsWith("--")) {
        flags[key] = next;
        i += 1;
      } else {
        flags[key] = true;
      }
    }
  }
  return { command, flags };
}

function getStringFlag(flags: Record<string, string | boolean>, key: string): string | undefined {
  const value = flags[key];
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function initDb(projectId: string): Firestore {
  const app = getApps().length > 0 ? getApps()[0] : initializeApp({ projectId });
  return getFirestore(app);
}

function writeBundleFile(outPath: string, bundle: BackupBundle): { bytes: number } {
  const resolved = path.resolve(outPath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const json = JSON.stringify(bundle);
  const buffer = resolved.endsWith(".gz")
    ? zlib.gzipSync(Buffer.from(json, "utf8"), { level: 9 })
    : Buffer.from(json, "utf8");
  fs.writeFileSync(resolved, buffer);
  return { bytes: buffer.byteLength };
}

function readBundleFile(inPath: string): unknown {
  const resolved = path.resolve(inPath);
  const raw = fs.readFileSync(resolved);
  const text = resolved.endsWith(".gz")
    ? zlib.gunzipSync(raw).toString("utf8")
    : raw.toString("utf8");
  return JSON.parse(text);
}

async function deleteCollectionDocs(db: Firestore, collectionName: string): Promise<number> {
  const snapshot = await db.collection(collectionName).get();
  if (snapshot.empty) return 0;

  let deleted = 0;
  for (let i = 0; i < snapshot.docs.length; i += BATCH_LIMIT) {
    const batch = db.batch();
    const slice = snapshot.docs.slice(i, i + BATCH_LIMIT);
    for (const doc of slice) {
      batch.delete(doc.ref);
    }
    await batch.commit();
    deleted += slice.length;
  }
  return deleted;
}

async function runExport(flags: Record<string, string | boolean>): Promise<void> {
  const projectId =
    getStringFlag(flags, "project") ??
    process.env.FIREBASE_PROJECT_ID ??
    process.env.GCLOUD_PROJECT ??
    "";
  const outPath = getStringFlag(flags, "out");
  if (!projectId) {
    throw new Error("Falta --project=<projectId> (o FIREBASE_PROJECT_ID).");
  }
  if (!outPath) {
    throw new Error("Falta --out=<ruta/respaldo.json.gz>.");
  }

  const startedAt = Date.now();
  const db = initDb(projectId);
  const collectionRefs = await db.listCollections();
  const collections: Record<string, Record<string, Record<string, unknown>>> = {};

  for (const colRef of collectionRefs) {
    const snapshot = await colRef.get();
    const docs: Record<string, Record<string, unknown>> = {};
    for (const doc of snapshot.docs) {
      docs[doc.id] = doc.data();
    }
    collections[colRef.id] = docs;
  }

  const bundle = buildBackupBundle({ projectId, collections });
  const { bytes } = writeBundleFile(outPath, bundle);
  const summary = {
    action: "export",
    projectId,
    outPath: path.resolve(outPath),
    collections: Object.keys(bundle.collections).length,
    documentCount: bundle.documentCount,
    bytes,
    sha256: bundle.sha256,
    durationMs: Date.now() - startedAt
  };
  console.log(JSON.stringify(summary, null, 2));
}

function runVerify(flags: Record<string, string | boolean>): void {
  const inPath = getStringFlag(flags, "in");
  if (!inPath) {
    throw new Error("Falta --in=<ruta/respaldo.json.gz>.");
  }

  const raw = readBundleFile(inPath);
  const result = verifyBackupBundle(raw);
  if (!result.ok) {
    console.error(JSON.stringify({ action: "verify", ok: false, error: result.error }, null, 2));
    process.exitCode = 1;
    return;
  }

  console.log(
    JSON.stringify(
      {
        action: "verify",
        ok: true,
        projectId: result.bundle.projectId,
        createdAt: result.bundle.createdAt,
        collections: Object.keys(result.bundle.collections).length,
        documentCount: result.bundle.documentCount,
        sha256: result.bundle.sha256,
        warnings: result.warnings
      },
      null,
      2
    )
  );
}

async function runRestore(flags: Record<string, string | boolean>): Promise<void> {
  const inPath = getStringFlag(flags, "in");
  const targetProjectId =
    getStringFlag(flags, "project") ??
    process.env.FIREBASE_PROJECT_ID ??
    process.env.GCLOUD_PROJECT ??
    "";
  const confirmProjectId = getStringFlag(flags, "confirm-restore");
  const wipeExisting = flags["wipe-existing"] === true;
  const allowProduction = flags["allow-production"] === true;

  if (!inPath) {
    throw new Error("Falta --in=<ruta/respaldo.json.gz>.");
  }

  const guard = assertRestoreSafety({
    targetProjectId,
    confirmProjectId,
    emulatorHost: process.env.FIRESTORE_EMULATOR_HOST,
    allowProduction
  });
  if (!guard.ok) {
    console.error(JSON.stringify({ action: "restore", ok: false, error: guard.error }, null, 2));
    process.exitCode = 1;
    return;
  }

  const raw = readBundleFile(inPath);
  const verified = verifyBackupBundle(raw);
  if (!verified.ok) {
    console.error(JSON.stringify({ action: "restore", ok: false, error: verified.error }, null, 2));
    process.exitCode = 1;
    return;
  }

  const startedAt = Date.now();
  const db = initDb(targetProjectId);
  const { bundle } = verified;

  let wipedCount = 0;
  if (wipeExisting) {
    const existingCols = await db.listCollections();
    for (const colRef of existingCols) {
      wipedCount += await deleteCollectionDocs(db, colRef.id);
    }
  }

  const constructors = {
    createTimestamp: (seconds: number, nanoseconds: number) => new Timestamp(seconds, nanoseconds),
    createGeoPoint: (latitude: number, longitude: number) => new GeoPoint(latitude, longitude),
    createReference: (docPath: string) => db.doc(docPath)
  };

  let restoredCount = 0;
  for (const [collectionName, docs] of Object.entries(bundle.collections)) {
    const entries = Object.entries(docs);
    for (let i = 0; i < entries.length; i += BATCH_LIMIT) {
      const batch = db.batch();
      const slice = entries.slice(i, i + BATCH_LIMIT);
      for (const [docId, docData] of slice) {
        const hydrated = deserializeFirestoreValue(docData, constructors) as Record<string, unknown>;
        batch.set(db.collection(collectionName).doc(docId), hydrated);
      }
      await batch.commit();
      restoredCount += slice.length;
    }
  }

  const verifiedCounts: Record<string, number> = {};
  for (const collectionName of Object.keys(bundle.collections)) {
    const snap = await db.collection(collectionName).get();
    verifiedCounts[collectionName] = snap.size;
    if (snap.size !== bundle.collectionCounts[collectionName]) {
      throw new Error(
        `Verificación post-restauración fallida en "${collectionName}": esperado ${bundle.collectionCounts[collectionName]}, encontrado ${snap.size}.`
      );
    }
  }

  console.log(
    JSON.stringify(
      {
        action: "restore",
        ok: true,
        targetProjectId,
        sourceProjectId: bundle.projectId,
        wipedCount,
        restoredCount,
        collections: Object.keys(verifiedCounts).length,
        sha256: bundle.sha256,
        durationMs: Date.now() - startedAt
      },
      null,
      2
    )
  );
}

async function main(): Promise<void> {
  const { command, flags } = parseArgs(process.argv.slice(2));
  if (command === "export") {
    await runExport(flags);
    return;
  }
  if (command === "verify") {
    runVerify(flags);
    return;
  }
  if (command === "restore") {
    await runRestore(flags);
    return;
  }

  console.error(
    "Uso: node scripts/backup-restore.ts <export|verify|restore> [--project=ID] [--out=FILE] [--in=FILE] [--confirm-restore=ID] [--wipe-existing] [--allow-production]"
  );
  process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
