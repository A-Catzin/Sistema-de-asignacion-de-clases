import { createHash } from "node:crypto";

export const BACKUP_SCHEMA_VERSION = 1 as const;

export const CRITICAL_COLLECTIONS = [
  "userProfiles",
  "careers",
  "academicCycles",
  "groups",
  "assignments"
] as const;

export interface SerializedTimestamp {
  __firestoreType: "timestamp";
  seconds: number;
  nanoseconds: number;
}

export interface SerializedDate {
  __firestoreType: "date";
  iso: string;
}

export interface SerializedBytes {
  __firestoreType: "bytes";
  base64: string;
}

export interface SerializedGeoPoint {
  __firestoreType: "geopoint";
  latitude: number;
  longitude: number;
}

export interface SerializedReference {
  __firestoreType: "reference";
  path: string;
}

export type BackupCollectionsPayload = Record<string, Record<string, Record<string, unknown>>>;

export interface BackupBundle {
  schemaVersion: typeof BACKUP_SCHEMA_VERSION;
  createdAt: string;
  projectId: string;
  collectionCounts: Record<string, number>;
  documentCount: number;
  sha256: string;
  collections: BackupCollectionsPayload;
}

export interface FirestoreValueConstructors {
  createTimestamp?: (seconds: number, nanoseconds: number) => unknown;
  createGeoPoint?: (latitude: number, longitude: number) => unknown;
  createReference?: (path: string) => unknown;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function serializeFirestoreValue(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (value instanceof Date) {
    return { __firestoreType: "date", iso: value.toISOString() } satisfies SerializedDate;
  }
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    return {
      __firestoreType: "bytes",
      base64: Buffer.from(value).toString("base64")
    } satisfies SerializedBytes;
  }
  if (Array.isArray(value)) {
    return value.map((item) => serializeFirestoreValue(item));
  }
  if (isPlainRecord(value)) {
    // Firestore Timestamp duck-typing (works with both firebase-admin and plain stubs)
    if (
      typeof value.seconds === "number" &&
      typeof value.nanoseconds === "number" &&
      typeof value.toDate === "function"
    ) {
      return {
        __firestoreType: "timestamp",
        seconds: value.seconds,
        nanoseconds: value.nanoseconds
      } satisfies SerializedTimestamp;
    }
    // Firestore GeoPoint duck-typing
    if (
      typeof value.latitude === "number" &&
      typeof value.longitude === "number" &&
      typeof value.isEqual === "function"
    ) {
      return {
        __firestoreType: "geopoint",
        latitude: value.latitude,
        longitude: value.longitude
      } satisfies SerializedGeoPoint;
    }
    // Firestore DocumentReference duck-typing
    if (typeof value.path === "string" && typeof value.id === "string" && typeof value.firestore === "object") {
      return {
        __firestoreType: "reference",
        path: value.path
      } satisfies SerializedReference;
    }
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const next = value[key];
      if (next !== undefined) {
        out[key] = serializeFirestoreValue(next);
      }
    }
    return out;
  }
  return value;
}

export function deserializeFirestoreValue(
  value: unknown,
  constructors: FirestoreValueConstructors = {}
): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => deserializeFirestoreValue(item, constructors));
  }
  if (isPlainRecord(value)) {
    const tag = value.__firestoreType;
    if (tag === "timestamp" && typeof value.seconds === "number" && typeof value.nanoseconds === "number") {
      return constructors.createTimestamp
        ? constructors.createTimestamp(value.seconds, value.nanoseconds)
        : new Date(value.seconds * 1000 + Math.floor(value.nanoseconds / 1_000_000));
    }
    if (tag === "date" && typeof value.iso === "string") {
      return new Date(value.iso);
    }
    if (tag === "bytes" && typeof value.base64 === "string") {
      return Buffer.from(value.base64, "base64");
    }
    if (tag === "geopoint" && typeof value.latitude === "number" && typeof value.longitude === "number") {
      return constructors.createGeoPoint
        ? constructors.createGeoPoint(value.latitude, value.longitude)
        : { latitude: value.latitude, longitude: value.longitude };
    }
    if (tag === "reference" && typeof value.path === "string") {
      return constructors.createReference ? constructors.createReference(value.path) : value.path;
    }
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      out[key] = deserializeFirestoreValue(entry, constructors);
    }
    return out;
  }
  return value;
}

function canonicalizeForHash(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((item) => canonicalizeForHash(item));
  if (isPlainRecord(value)) {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      sorted[key] = canonicalizeForHash(value[key]);
    }
    return sorted;
  }
  return value;
}

export function computeCollectionsSha256(collections: BackupCollectionsPayload): string {
  const canonical = JSON.stringify(canonicalizeForHash(collections));
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

export function buildBackupBundle(input: {
  projectId: string;
  createdAt?: string;
  collections: Record<string, Record<string, Record<string, unknown>>>;
}): BackupBundle {
  const normalizedCollections: BackupCollectionsPayload = {};
  const collectionCounts: Record<string, number> = {};
  let documentCount = 0;

  for (const collectionName of Object.keys(input.collections).sort()) {
    const docs = input.collections[collectionName] ?? {};
    const normalizedDocs: Record<string, Record<string, unknown>> = {};
    const docIds = Object.keys(docs).sort();
    for (const docId of docIds) {
      normalizedDocs[docId] = serializeFirestoreValue(docs[docId]) as Record<string, unknown>;
    }
    normalizedCollections[collectionName] = normalizedDocs;
    collectionCounts[collectionName] = docIds.length;
    documentCount += docIds.length;
  }

  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    createdAt: input.createdAt ?? new Date().toISOString(),
    projectId: input.projectId,
    collectionCounts,
    documentCount,
    sha256: computeCollectionsSha256(normalizedCollections),
    collections: normalizedCollections
  };
}

export type VerifyBundleResult =
  | { ok: true; bundle: BackupBundle; warnings: string[] }
  | { ok: false; error: string };

export function verifyBackupBundle(raw: unknown): VerifyBundleResult {
  if (!isPlainRecord(raw)) {
    return { ok: false, error: "El archivo de respaldo no es un objeto JSON válido." };
  }
  if (raw.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Versión de esquema no compatible: ${String(raw.schemaVersion)}. Esperada: ${BACKUP_SCHEMA_VERSION}.`
    };
  }
  if (typeof raw.projectId !== "string" || raw.projectId.trim().length === 0) {
    return { ok: false, error: "El respaldo no declara projectId." };
  }
  if (typeof raw.createdAt !== "string" || Number.isNaN(Date.parse(raw.createdAt))) {
    return { ok: false, error: "El respaldo no tiene una fecha createdAt válida." };
  }
  if (typeof raw.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(raw.sha256)) {
    return { ok: false, error: "El respaldo no contiene un checksum SHA-256 válido." };
  }
  if (!isPlainRecord(raw.collections) || !isPlainRecord(raw.collectionCounts)) {
    return { ok: false, error: "Faltan colecciones o conteos en el manifiesto del respaldo." };
  }

  const collections = raw.collections as BackupCollectionsPayload;
  const declaredCounts = raw.collectionCounts as Record<string, unknown>;
  let actualTotal = 0;

  for (const [name, docs] of Object.entries(collections)) {
    if (!isPlainRecord(docs)) {
      return { ok: false, error: `La colección "${name}" no tiene estructura de documentos válida.` };
    }
    const count = Object.keys(docs).length;
    if (declaredCounts[name] !== count) {
      return {
        ok: false,
        error: `Conteo inconsistente en "${name}": declarado ${String(declaredCounts[name])}, real ${count}.`
      };
    }
    actualTotal += count;
  }

  if (raw.documentCount !== actualTotal) {
    return {
      ok: false,
      error: `Conteo total inconsistente: declarado ${String(raw.documentCount)}, real ${actualTotal}.`
    };
  }

  const actualSha = computeCollectionsSha256(collections);
  if (actualSha !== raw.sha256) {
    return {
      ok: false,
      error: `Checksum SHA-256 inválido: esperado ${raw.sha256}, calculado ${actualSha}.`
    };
  }

  const warnings: string[] = [];
  for (const critical of CRITICAL_COLLECTIONS) {
    if (!collections[critical] || Object.keys(collections[critical]).length === 0) {
      warnings.push(`Colección crítica vacía o ausente: ${critical}`);
    }
  }

  return {
    ok: true,
    bundle: raw as unknown as BackupBundle,
    warnings
  };
}

export function assertRestoreSafety(input: {
  targetProjectId: string;
  confirmProjectId?: string;
  emulatorHost?: string;
  allowProduction?: boolean;
}): { ok: true } | { ok: false; error: string } {
  const target = input.targetProjectId.trim();
  if (!target) {
    return { ok: false, error: "Debe especificarse un projectId de destino para restaurar." };
  }
  if (input.confirmProjectId !== target) {
    return {
      ok: false,
      error: `Confirmación requerida: pasa --confirm-restore=${target} para autorizar la escritura.`
    };
  }
  const hasEmulator = Boolean(input.emulatorHost?.trim());
  if (!hasEmulator && !input.allowProduction) {
    return {
      ok: false,
      error:
        "Bloqueo fail-closed: sin FIRESTORE_EMULATOR_HOST debes pasar --allow-production además de --confirm-restore."
    };
  }
  return { ok: true };
}
