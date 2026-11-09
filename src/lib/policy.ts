/**
 * Versioned v1 trial policy (PLAN.md section 3 and 4). Changing any value is a policy change:
 * bump POLICY.version and describe the change on the methodology page.
 */
export const POLICY = {
  version: "2026-11-v1-trial",
  challenge: {
    minEligibleSupporters: 10,
    minSupportShare: 0.75,
  },
  eligibility: {
    minAccountAgeDays: 7,
    minAcceptedEvidence: 5,
    minDistinctChecks: 3,
  },
  review: {
    agreeingReviewersRequired: 2,
  },
  grades: {
    minResolvedAssertions: 20,
    mostlySupportedFrom: 0.9,
    mixedFrom: 0.6,
  },
  budget: {
    /** Approved by the user for the first month of local evaluation. */
    initialLimitUsd: 25,
    /** New paid work stops once committed + reserved spending reaches this value. */
    admissionCapUsd: 20,
    /** Part of the allowance reserved for the initial live research evaluation. */
    evaluationCapUsd: 5,
  },
  research: {
    deadlineMinutes: 10,
    clarificationWaitDays: 7,
    maxDocuments: 8,
    reuseOwnResearchDays: 30,
  },
} as const;

export type GradeBand = "insufficient_history" | "mostly_supported" | "mixed" | "frequent_inaccuracies";

export function gradeBand(eligible: number, supported: number): GradeBand {
  if (eligible < POLICY.grades.minResolvedAssertions) return "insufficient_history";
  const share = supported / eligible;
  if (share >= POLICY.grades.mostlySupportedFrom) return "mostly_supported";
  if (share >= POLICY.grades.mixedFrom) return "mixed";
  return "frequent_inaccuracies";
}

export function challengeThresholdMet(supportEligible: number, opposeEligible: number): boolean {
  const total = supportEligible + opposeEligible;
  return (
    supportEligible >= POLICY.challenge.minEligibleSupporters &&
    total > 0 &&
    supportEligible / total >= POLICY.challenge.minSupportShare
  );
}
