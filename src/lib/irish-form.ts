export type IrishFormStatus = "candidate" | "sourced" | "verified";

export function irishFormLabel(status: string | null | undefined): {
  ga: string;
  en: string;
  status: IrishFormStatus;
} {
  if (status === "verified" || status === "COUNCIL_APPROVED") {
    return { ga: "Fíoraithe", en: "Verified", status: "verified" };
  }
  if (
    status === "sourced" ||
    status === "LOGAINM_VERIFIED" ||
    status === "OSM_TAGGED"
  ) {
    return { ga: "Foinse aitheanta", en: "Sourced", status: "sourced" };
  }
  return { ga: "Iarrthóir", en: "Candidate", status: "candidate" };
}

/** Nextdoor drafts: plain text only. Flag markdown bold and long dashes. */
export function nextdoorDraftWarnings(text: string): string[] {
  const warnings: string[] = [];
  if (/\*\*[^*]+\*\*/.test(text) || /__[^_]+__/.test(text)) {
    warnings.push("Tá cló trom markdown sa dréacht - Nextdoor glacann le gnáth-théacs amháin.");
  }
  if (/[—–]/.test(text)) {
    warnings.push("Tá fleasc fhada sa dréacht - úsáid fleasc shingil (-) amháin.");
  }
  return warnings;
}
