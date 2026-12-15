import type { GroundingSourceRef } from "@/types/lecturer";

interface EuropePmcResultItem {
  pmid?: string;
  title?: string;
  journalTitle?: string;
  pubYear?: string;
  pmcid?: string;
}

/**
 * Fetches peer-reviewed clinical grounding from Europe PMC so the Deep Mentor Planner
 * can enrich explanations with physiological mechanisms and guideline updates
 * without paraphrasing the student's textbook.
 */
export async function fetchAuthoritativeGrounding(params: {
  topicTitle: string;
  clinicalEntities?: string[];
  timeoutMs?: number;
}): Promise<{ sources: GroundingSourceRef[]; promptBlock: string }> {
  const { topicTitle, clinicalEntities = [], timeoutMs = 4500 } = params;
  const cleanTopic = topicTitle.trim();

  if (!cleanTopic || process.env.VITEST) {
    return { sources: [], promptBlock: "" };
  }

  const extraTerms = clinicalEntities
    .map((e) => e.trim())
    .filter(Boolean)
    .slice(0, 2)
    .join(" ");
  const query = `(${cleanTopic}${extraTerms ? ` ${extraTerms}` : ""}) AND (guideline OR pathophysiology OR review)`;

  try {
    const url = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(
      query
    )}&resultType=lite&pageSize=3&sort=CITED%20desc&format=json`;

    const res = await fetch(url, {
      method: "GET",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      return { sources: [], promptBlock: "" };
    }

    const payload = (await res.json()) as {
      resultList?: { result?: EuropePmcResultItem[] };
    };
    const rawItems = Array.isArray(payload?.resultList?.result)
      ? payload.resultList.result
      : [];

    const sources: GroundingSourceRef[] = rawItems
      .filter((item) => item?.title)
      .slice(0, 3)
      .map((item) => ({
        title: String(item.title).trim(),
        source: String(item.journalTitle || "Europe PMC").trim(),
        year: item.pubYear ? String(item.pubYear).trim() : undefined,
        pmid: item.pmid ? String(item.pmid).trim() : undefined,
        url: item.pmid
          ? `https://pubmed.ncbi.nlm.nih.gov/${String(item.pmid).trim()}/`
          : undefined,
      }));

    if (sources.length === 0) {
      return { sources: [], promptBlock: "" };
    }

    const citationsText = sources
      .map(
        (s, idx) =>
          `${idx + 1}. ${s.title} (${s.source}${s.year ? `, ${s.year}` : ""}${
            s.pmid ? `, PMID:${s.pmid}` : ""
          })`
      )
      .join("\n");

    const promptBlock = [
      `Authoritative Clinical Literature Grounding (use to deepen physiological & bedside reasoning; never contradict the student's Scope silently — if newer guidelines differ from the textbook threshold, state both explicitly as a Dual-Anchor Callout):`,
      citationsText,
    ].join("\n");

    return { sources, promptBlock };
  } catch {
    return { sources: [], promptBlock: "" };
  }
}
