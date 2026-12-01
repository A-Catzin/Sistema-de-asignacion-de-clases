import { describe, expect, it } from "vitest";
import {
  computeContrastRatio,
  evaluatePeakWeekQuotaScenario,
  FIREBASE_AUTH_FREE_MAU,
  FIRESTORE_FREE_DAILY_DELETES,
  FIRESTORE_FREE_DAILY_READS,
  FIRESTORE_FREE_DAILY_WRITES,
  FIRESTORE_FREE_STORAGE_BYTES
} from "@/domain/operations/quota-calculator";

describe("T26 multi-service $0 quota calculator & WCAG contrast helper", () => {
  it("exposes authoritative Firestore & Firebase Auth free-tier reference constants", () => {
    expect(FIRESTORE_FREE_DAILY_READS).toBe(50_000);
    expect(FIRESTORE_FREE_DAILY_WRITES).toBe(20_000);
    expect(FIRESTORE_FREE_DAILY_DELETES).toBe(20_000);
    expect(FIRESTORE_FREE_STORAGE_BYTES).toBe(1_073_741_824);
    expect(FIREBASE_AUTH_FREE_MAU).toBe(50_000);
  });

  it("models 1,000 active groups over a 5-day peak window within free Firestore/Auth quotas when coordinator reads are scoped", () => {
    const result = evaluatePeakWeekQuotaScenario({
      activeGroups: 1000,
      avgBlocksPerGroup: 13,
      peakWindowDays: 5,
      mutationChurnRatio: 0.25,
      totalUsers: 30,
      habitualConcurrentUsers: 6,
      peakConcurrentUsers: 15,
      coordinatorsCount: 10,
      dailyScopedPageLoadsPerCoordinator: 6,
      avgReadsPerScopedCoordinatorLoad: 350,
      dailyAdminGlobalReportLoads: 0,
      dailyDefinedScheduleLookups: 40
    });

    expect(result.firestore.dailyWrites).toBeLessThanOrEqual(FIRESTORE_FREE_DAILY_WRITES);
    expect(result.firestore.dailyReads).toBeLessThanOrEqual(FIRESTORE_FREE_DAILY_READS);
    expect(result.firestore.withinFreeTier).toBe(true);
    expect(result.auth.withinFreeTier).toBe(true);
    expect(result.auth.mauUtilizationPct).toBeLessThan(1);
    expect(result.storage.estimatedBytes).toBeLessThan(FIRESTORE_FREE_STORAGE_BYTES * 0.05);
    expect(result.disclaimers.length).toBeGreaterThanOrEqual(3);
    expect(result.disclaimers.some((d) => /Blaze|tope/i.test(d))).toBe(true);
    expect(result.disclaimers.some((d) => /PITR|backup|TTL/i.test(d))).toBe(true);
  });

  it("flags peak-week write pressure honestly for 1,300 groups with 25% churn in 5 days vs 7 days", () => {
    const fiveDaysWithChurn = evaluatePeakWeekQuotaScenario({
      activeGroups: 1300,
      avgBlocksPerGroup: 13,
      peakWindowDays: 5,
      mutationChurnRatio: 0.25,
      totalUsers: 30,
      habitualConcurrentUsers: 6,
      peakConcurrentUsers: 20,
      coordinatorsCount: 10,
      dailyScopedPageLoadsPerCoordinator: 6,
      avgReadsPerScopedCoordinatorLoad: 400,
      dailyAdminGlobalReportLoads: 0,
      dailyDefinedScheduleLookups: 50
    });

    // 1300 * 13 * 1.25 = 21,125 mutations * 5 writes / 5 days = 21,125 writes/day (> 20,000 free/day)
    expect(fiveDaysWithChurn.firestore.dailyWrites).toBeGreaterThan(FIRESTORE_FREE_DAILY_WRITES);
    expect(fiveDaysWithChurn.firestore.withinFreeTier).toBe(false);
    expect(fiveDaysWithChurn.riskNotes.some((n) => /escrituras/i.test(n))).toBe(true);

    const sevenDaysWithChurn = evaluatePeakWeekQuotaScenario({
      activeGroups: 1300,
      avgBlocksPerGroup: 13,
      peakWindowDays: 7,
      mutationChurnRatio: 0.25,
      totalUsers: 30,
      habitualConcurrentUsers: 6,
      peakConcurrentUsers: 20,
      coordinatorsCount: 10,
      dailyScopedPageLoadsPerCoordinator: 6,
      avgReadsPerScopedCoordinatorLoad: 350,
      dailyAdminGlobalReportLoads: 0,
      dailyDefinedScheduleLookups: 50
    });

    expect(sevenDaysWithChurn.firestore.dailyWrites).toBeLessThanOrEqual(FIRESTORE_FREE_DAILY_WRITES);
    expect(sevenDaysWithChurn.firestore.dailyReads).toBeLessThanOrEqual(FIRESTORE_FREE_DAILY_READS);
    expect(sevenDaysWithChurn.firestore.withinFreeTier).toBe(true);
  });

  it("flags read quota blowup when global full-university admin reports run repeatedly on peak days", () => {
    const result = evaluatePeakWeekQuotaScenario({
      activeGroups: 1300,
      avgBlocksPerGroup: 13,
      peakWindowDays: 7,
      mutationChurnRatio: 0.25,
      totalUsers: 30,
      habitualConcurrentUsers: 6,
      peakConcurrentUsers: 15,
      coordinatorsCount: 10,
      dailyScopedPageLoadsPerCoordinator: 6,
      avgReadsPerScopedCoordinatorLoad: 400,
      dailyAdminGlobalReportLoads: 3,
      dailyDefinedScheduleLookups: 40
    });

    expect(result.firestore.dailyReads).toBeGreaterThan(FIRESTORE_FREE_DAILY_READS);
    expect(result.firestore.withinFreeTier).toBe(false);
  });

  it("computes WCAG 2.x contrast ratios accurately for DESIGN.md light and dark theme pairs", () => {
    expect(computeContrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 1);
    expect(computeContrastRatio("#ffffff", "#fff")).toBeCloseTo(1, 2);

    // Light theme primary pairs from docs/DESIGN.md
    expect(computeContrastRatio("#0f172a", "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(computeContrastRatio("#475569", "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(computeContrastRatio("#1e3a5f", "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(computeContrastRatio("#64748b", "#ffffff")).toBeGreaterThanOrEqual(4.5);

    // Dark theme pairs from docs/DESIGN.md
    expect(computeContrastRatio("#f8fafc", "#0f172a")).toBeGreaterThanOrEqual(4.5);
    expect(computeContrastRatio("#94a3b8", "#0f172a")).toBeGreaterThanOrEqual(4.5);
    expect(computeContrastRatio("#94a3b8", "#1e293b")).toBeGreaterThanOrEqual(4.5);
    expect(computeContrastRatio("#60a5fa", "#0f172a")).toBeGreaterThanOrEqual(4.5);
  });
});
