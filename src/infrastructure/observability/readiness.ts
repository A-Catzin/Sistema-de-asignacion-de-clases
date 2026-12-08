import { describeError, type LogEntry } from "./logger";

export type ReadinessCheckName = "firestore" | "auth";
export type ReadinessProbe = () => Promise<unknown>;

export type ReadinessResult = Readonly<{
  httpStatus: 200 | 503;
  body: {
    status: "ready" | "not-ready";
    checks: Record<ReadinessCheckName, "ok" | "fail">;
  };
}>;

type ReadinessOptions = Readonly<{
  probes: Record<ReadinessCheckName, ReadinessProbe>;
  log: (entry: LogEntry) => void;
  timeoutMs?: number;
  // A public endpoint must not turn each request into a Firestore read.
  cacheMs?: number;
  now?: () => number;
}>;

function withTimeout(probe: ReadinessProbe, timeoutMs: number): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Probe timed out after ${timeoutMs} ms`)), timeoutMs);
  });
  return Promise.race([probe(), timeout]).finally(() => clearTimeout(timer));
}

export function createReadinessChecker(options: ReadinessOptions): () => Promise<ReadinessResult> {
  const timeoutMs = options.timeoutMs ?? 3_000;
  const cacheMs = options.cacheMs ?? 30_000;
  const now = options.now ?? Date.now;
  let cached: { at: number; result: ReadinessResult } | undefined;
  let inFlight: Promise<ReadinessResult> | undefined;

  async function run(): Promise<ReadinessResult> {
    const names = Object.keys(options.probes) as ReadinessCheckName[];
    const outcomes = await Promise.allSettled(
      names.map((name) => withTimeout(options.probes[name], timeoutMs))
    );

    const checks = {} as Record<ReadinessCheckName, "ok" | "fail">;
    outcomes.forEach((outcome, index) => {
      const name = names[index];
      checks[name] = outcome.status === "fulfilled" ? "ok" : "fail";
      if (outcome.status === "rejected") {
        const { errorName, errorMessage } = describeError(outcome.reason);
        options.log({
          severity: "ERROR",
          message: `Readiness check ${name} failed: ${errorMessage}`,
          event: "readiness-check-failed",
          check: name,
          errorName
        });
      }
    });

    const ready = Object.values(checks).every((value) => value === "ok");
    return {
      httpStatus: ready ? 200 : 503,
      body: { status: ready ? "ready" : "not-ready", checks }
    };
  }

  return async () => {
    if (cached && now() - cached.at < cacheMs) return cached.result;
    if (!inFlight) {
      inFlight = run()
        .then((result) => {
          cached = { at: now(), result };
          return result;
        })
        .finally(() => {
          inFlight = undefined;
        });
    }
    return inFlight;
  };
}
