export const FIRESTORE_FREE_DAILY_READS = 50_000;
export const FIRESTORE_FREE_DAILY_WRITES = 20_000;
export const FIRESTORE_FREE_DAILY_DELETES = 20_000;
export const FIRESTORE_FREE_STORAGE_BYTES = 1_073_741_824; // 1 GiB
export const FIRESTORE_FREE_MONTHLY_EGRESS_BYTES = 10 * 1_073_741_824; // 10 GiB/month
export const FIREBASE_AUTH_FREE_MAU = 50_000;

export type PeakWeekQuotaInput = Readonly<{
  activeGroups: number;
  avgBlocksPerGroup: number;
  peakWindowDays: number;
  mutationChurnRatio: number;
  totalUsers: number;
  habitualConcurrentUsers: number;
  peakConcurrentUsers: number;
  coordinatorsCount: number;
  dailyScopedPageLoadsPerCoordinator: number;
  avgReadsPerScopedCoordinatorLoad: number;
  dailyAdminGlobalReportLoads: number;
  dailyDefinedScheduleLookups: number;
  readsPerMutation?: number;
  writesPerMutation?: number;
}>;

export type QuotaEvaluationResult = Readonly<{
  firestore: Readonly<{
    totalMutations: number;
    dailyMutations: number;
    dailyWrites: number;
    dailyReads: number;
    writeUtilizationPct: number;
    readUtilizationPct: number;
    writeHeadroomPct: number;
    readHeadroomPct: number;
    withinFreeTier: boolean;
  }>;
  storage: Readonly<{
    estimatedBytes: number;
    utilizationPct: number;
    withinFreeTier: boolean;
  }>;
  auth: Readonly<{
    monthlyActiveUsers: number;
    mauUtilizationPct: number;
    withinFreeTier: boolean;
  }>;
  riskNotes: readonly string[];
  disclaimers: readonly string[];
}>;

function roundPct(value: number): number {
  return Math.round(value * 100) / 100;
}

export function evaluatePeakWeekQuotaScenario(input: PeakWeekQuotaInput): QuotaEvaluationResult {
  const days = Math.max(1, input.peakWindowDays);
  const readsPerMutation = input.readsPerMutation ?? 8;
  const writesPerMutation = input.writesPerMutation ?? 5;

  const baseAssignments = Math.max(0, Math.round(input.activeGroups * input.avgBlocksPerGroup));
  const totalMutations = Math.ceil(baseAssignments * (1 + Math.max(0, input.mutationChurnRatio)));
  const dailyMutations = Math.ceil(totalMutations / days);

  const dailyWrites = dailyMutations * writesPerMutation;
  const mutationReadsPerDay = dailyMutations * readsPerMutation;
  const coordinatorNavReadsPerDay =
    Math.max(0, input.coordinatorsCount) *
    Math.max(0, input.dailyScopedPageLoadsPerCoordinator) *
    Math.max(0, input.avgReadsPerScopedCoordinatorLoad);
  // A full-university admin report/incomplete-data load reads groups + active assignments + catalogs.
  const fullUniversityAdminScanReads = Math.max(200, input.activeGroups + baseAssignments + 400);
  const adminReportReadsPerDay =
    Math.max(0, input.dailyAdminGlobalReportLoads) * fullUniversityAdminScanReads;
  // Paginated defined schedule list (~26 docs) + single group lookup (~15 docs) = ~41 reads.
  const definedScheduleReadsPerDay = Math.max(0, input.dailyDefinedScheduleLookups) * 41;

  const dailyReads =
    mutationReadsPerDay +
    coordinatorNavReadsPerDay +
    adminReportReadsPerDay +
    definedScheduleReadsPerDay;

  const writeUtilizationPct = roundPct((dailyWrites / FIRESTORE_FREE_DAILY_WRITES) * 100);
  const readUtilizationPct = roundPct((dailyReads / FIRESTORE_FREE_DAILY_READS) * 100);
  const writeHeadroomPct = roundPct(100 - writeUtilizationPct);
  const readHeadroomPct = roundPct(100 - readUtilizationPct);
  const firestoreWithinFreeTier =
    dailyWrites <= FIRESTORE_FREE_DAILY_WRITES && dailyReads <= FIRESTORE_FREE_DAILY_READS;

  // Conservative per-document footprint including Firestore index overhead.
  const estimatedBytes =
    baseAssignments * 650 +
    input.activeGroups * 400 +
    totalMutations * 500 +
    input.activeGroups * 5 * 220 +
    250_000;
  const storageUtilizationPct = roundPct((estimatedBytes / FIRESTORE_FREE_STORAGE_BYTES) * 100);

  const mauUtilizationPct = roundPct((input.totalUsers / FIREBASE_AUTH_FREE_MAU) * 100);

  const riskNotes: string[] = [];
  if (dailyWrites > FIRESTORE_FREE_DAILY_WRITES) {
    riskNotes.push(
      `Las escrituras diarias proyectadas (${dailyWrites.toLocaleString("en-US")}/día) superan la cuota gratuita de 20,000 escrituras/día; ampliar la ventana de captura a 7 días o reducir retrabajo evita cargos.`
    );
  } else if (writeUtilizationPct >= 80) {
    riskNotes.push(
      `Uso elevado de escrituras (${writeUtilizationPct}% de la cuota diaria de 20,000); vigilar picos de edición/cancelación.`
    );
  }

  if (dailyReads > FIRESTORE_FREE_DAILY_READS) {
    riskNotes.push(
      `Las lecturas diarias proyectadas (${dailyReads.toLocaleString("en-US")}/día) superan la cuota gratuita de 50,000 lecturas/día; evitar recargas repetidas de reportes globales de administrador en días pico.`
    );
  } else if (readUtilizationPct >= 80) {
    riskNotes.push(
      `Uso elevado de lecturas (${readUtilizationPct}% de la cuota diaria de 50,000); mantener consultas acotadas por ámbito.`
    );
  }

  if (input.peakConcurrentUsers >= 15) {
    riskNotes.push(
      `Picos de ${input.peakConcurrentUsers} usuarios simultáneos requieren control de contención (HTTP 409 limpio) y validación de hosting SSR en T27.`
    );
  }

  const disclaimers = [
    "No se declara costo $0 garantizado: Firebase Blaze no incluye un tope duro de gasto para Cloud Firestore y las alertas de presupuesto solo notifican.",
    "Capacidades nativas de Firestore como PITR, backups administrados y TTL no tienen cuota gratuita; permanecen deshabilitadas bajo la política de T02/T28.",
    "Las cuotas diarias de Firestore se reinician a medianoche hora del Pacífico (PT), no en la zona horaria de Cancún.",
    "El consumo de hosting/ejecución SSR Next.js, Cloud Build, Artifact Registry y Cloud Logging depende del proveedor de despliegue y debe validarse en T27."
  ];

  return {
    firestore: {
      totalMutations,
      dailyMutations,
      dailyWrites,
      dailyReads,
      writeUtilizationPct,
      readUtilizationPct,
      writeHeadroomPct,
      readHeadroomPct,
      withinFreeTier: firestoreWithinFreeTier
    },
    storage: {
      estimatedBytes,
      utilizationPct: storageUtilizationPct,
      withinFreeTier: estimatedBytes <= FIRESTORE_FREE_STORAGE_BYTES
    },
    auth: {
      monthlyActiveUsers: input.totalUsers,
      mauUtilizationPct,
      withinFreeTier: input.totalUsers <= FIREBASE_AUTH_FREE_MAU
    },
    riskNotes,
    disclaimers
  };
}

function parseColorToRgb(raw: string): [number, number, number] {
  const value = raw.trim().toLowerCase();

  const rgbMatch = value.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/);
  if (rgbMatch) {
    return [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])];
  }

  const hex = value.startsWith("#") ? value.slice(1) : value;
  if (hex.length === 3 && /^[0-9a-f]{3}$/.test(hex)) {
    return [
      parseInt(hex[0] + hex[0], 16),
      parseInt(hex[1] + hex[1], 16),
      parseInt(hex[2] + hex[2], 16)
    ];
  }
  if (hex.length === 6 && /^[0-9a-f]{6}$/.test(hex)) {
    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16)
    ];
  }

  throw new Error(`Unsupported color format for contrast calculation: "${raw}"`);
}

function relativeLuminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map((channel) => {
    const srgb = channel / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function computeContrastRatio(colorA: string, colorB: string): number {
  const lumA = relativeLuminance(parseColorToRgb(colorA));
  const lumB = relativeLuminance(parseColorToRgb(colorB));
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}
