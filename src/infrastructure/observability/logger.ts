// Structured server logs for Cloud Logging. App Hosting runs on Cloud Run, which
// parses one JSON object per line and maps `severity` and `message` to the entry.
// Never log headers, cookies, query strings, tokens or personal data.

export type LogSeverity = "DEBUG" | "INFO" | "WARNING" | "ERROR" | "CRITICAL";

export type LogEntry = Readonly<{
  severity: LogSeverity;
  message: string;
  event: string;
  [field: string]: string | number | boolean | undefined;
}>;

const MAX_MESSAGE_LENGTH = 500;

const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const BEARER_PATTERN = /Bearer\s+\S+/gi;
const JWT_PATTERN = /\beyJ[\w-]+\.[\w-]+\.[\w-]+/g;
const OPAQUE_TOKEN_PATTERN = /[A-Za-z0-9_-]{32,}/g;

export function redactSensitiveText(text: string): string {
  const redacted = text
    .replace(EMAIL_PATTERN, "[email]")
    .replace(BEARER_PATTERN, "[token]")
    .replace(JWT_PATTERN, "[token]")
    .replace(OPAQUE_TOKEN_PATTERN, "[token]");
  return redacted.length > MAX_MESSAGE_LENGTH ? redacted.slice(0, MAX_MESSAGE_LENGTH) : redacted;
}

export function stripQuery(requestPath: string): string {
  const end = requestPath.search(/[?#]/);
  return end === -1 ? requestPath : requestPath.slice(0, end);
}

export function formatLogEntry(entry: LogEntry): string {
  return JSON.stringify(entry);
}

export function writeLog(entry: LogEntry): void {
  const line = formatLogEntry(entry);
  if (entry.severity === "ERROR" || entry.severity === "CRITICAL") {
    console.error(line);
  } else {
    console.log(line);
  }
}

export function describeError(error: unknown): { errorName: string; errorMessage: string } {
  if (error instanceof Error) {
    return { errorName: error.name, errorMessage: redactSensitiveText(error.message) };
  }
  return { errorName: "NonError", errorMessage: redactSensitiveText(String(error)) };
}

type RequestInfo = Readonly<{ path: string; method: string; headers?: unknown }>;
type RequestContext = Readonly<{ routerKind: string; routePath: string; routeType: string }>;

export function buildRequestErrorEntry(
  error: unknown,
  request: RequestInfo,
  context: RequestContext
): LogEntry {
  const { errorName, errorMessage } = describeError(error);
  const digest =
    typeof error === "object" && error !== null && "digest" in error
      ? String((error as { digest: unknown }).digest)
      : undefined;

  return {
    severity: "ERROR",
    message: `${request.method} ${stripQuery(request.path)} failed: ${errorMessage}`,
    event: "request-error",
    errorName,
    digest,
    method: request.method,
    path: stripQuery(request.path),
    routePath: context.routePath,
    routeType: context.routeType,
    routerKind: context.routerKind
  };
}
