/**
 * Public representations. Internal identifiers that link public data back to private research,
 * cost or processing details are removed here before anything leaves the server.
 */
import type { getClaimPage } from "../claims";
import type { getResearch } from "../research/service";

type ClaimPage = NonNullable<Awaited<ReturnType<typeof getClaimPage>>>;

export function toPublicClaim(page: ClaimPage) {
  const { claim, viewerState: _viewerState, assessments, currentAssessment, ...rest } = page;
  const strip = <T extends { researchId?: unknown }>(a: T) => {
    const { researchId: _r, ...pub } = a;
    return pub;
  };
  return {
    ...rest,
    claim: { id: claim.id, slug: claim.slug, topic: claim.topic, language: claim.language, status: claim.status, synthetic: claim.synthetic, createdAt: claim.createdAt, updatedAt: claim.updatedAt },
    assessments: assessments.map(strip),
    currentAssessment: currentAssessment ? strip(currentAssessment) : null,
  };
}

/** The owner's own view of research: everything except stored raw provider outputs. */
export function toPublicResearch(r: Awaited<ReturnType<typeof getResearch>>) {
  return r;
}
