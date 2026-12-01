import "server-only";

import type {
  CollectionReference,
  DocumentData,
  Firestore,
  Query,
  QueryDocumentSnapshot,
  Transaction
} from "firebase-admin/firestore";

export function chunkArray<T>(items: readonly T[], size = 30): T[][] {
  if (!Number.isInteger(size) || size <= 0) {
    throw new RangeError("chunkArray size must be a positive integer.");
  }
  const unique = [...new Set(items)].filter((item) => item !== undefined && item !== null);
  const chunks: T[][] = [];
  for (let index = 0; index < unique.length; index += size) {
    chunks.push(unique.slice(index, index + size));
  }
  return chunks;
}

export async function getDocsById(
  db: Firestore,
  collectionName: string,
  ids: readonly string[]
): Promise<Array<{ id: string; data: () => DocumentData }>> {
  const cleanIds = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
  if (cleanIds.length === 0) return [];

  const results: Array<{ id: string; data: () => DocumentData }> = [];
  for (const chunk of chunkArray(cleanIds, 450)) {
    const refs = chunk.map((id) => db.collection(collectionName).doc(id));
    const snaps = await db.getAll(...refs);
    for (const snap of snaps) {
      if (snap.exists) {
        const data = snap.data();
        if (data) {
          results.push({ id: snap.id, data: () => data });
        }
      }
    }
  }
  return results;
}

export async function queryWhereIn(
  collectionRef: CollectionReference,
  field: string,
  values: readonly string[],
  extraFilter?: (query: Query) => Query
): Promise<QueryDocumentSnapshot[]> {
  const cleanValues = [...new Set(values.map((value) => value.trim()).filter(Boolean))];
  if (cleanValues.length === 0) return [];

  const chunks = chunkArray(cleanValues, 30);
  const snapshots = await Promise.all(
    chunks.map((chunk) => {
      let query: Query = collectionRef.where(field, "in", chunk);
      if (extraFilter) {
        query = extraFilter(query);
      }
      return query.get();
    })
  );

  const deduped = new Map<string, QueryDocumentSnapshot>();
  for (const snap of snapshots) {
    for (const doc of snap.docs) {
      deduped.set(doc.id, doc);
    }
  }
  return [...deduped.values()];
}

export function isFirestoreContentionError(err: unknown): boolean {
  const code = (err as { code?: unknown })?.code;
  const msg = err instanceof Error ? err.message : String(err);
  return (
    code === 10 ||
    code === 4 ||
    code === 6 ||
    /ABORTED|DEADLINE_EXCEEDED|ALREADY_EXISTS|contention|max attempts|lock timeout|transaction is invalid or closed|transaction has expired/i.test(
      msg
    )
  );
}

export async function runTransactionWithEmulatorRetry<T>(
  db: Firestore,
  updateFn: (tx: Transaction) => Promise<T>,
  maxOuterAttempts = 3
): Promise<T> {
  for (let attempt = 0; attempt < maxOuterAttempts; attempt++) {
    try {
      return await db.runTransaction(updateFn, { maxAttempts: 8 });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      const retryable =
        /transaction is invalid or closed|transaction has expired|lock timeout|ABORTED/i.test(msg);
      if (retryable && attempt + 1 < maxOuterAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 40 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }
  throw new Error("Transaction max attempts exceeded");
}
