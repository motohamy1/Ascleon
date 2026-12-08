import { NextRequest, NextResponse } from "next/server";
import { getWhiteboardAccess } from "@/lib/whiteboard/feature-gate";

export const dynamic = "force-dynamic";

export type SecondaryStructureCode = "H" | "S" | "C";

export interface ProteinChainPoint {
  x: number;
  y: number;
  z: number;
  ss: SecondaryStructureCode;
  resSeq: number;
}

export interface ProteinChainData {
  id: string;
  points: ProteinChainPoint[];
}

export interface ProteinLigandAtom {
  resName: string;
  element: string;
  x: number;
  y: number;
  z: number;
}

export interface Protein3DResponse {
  pdbId: string;
  title: string;
  chains: ProteinChainData[];
  ligands: ProteinLigandAtom[];
}

const CURATED_PROTEIN_PDB: Record<string, string> = {
  hemoglobin: "1GZX",
  haemoglobin: "1GZX",
  insulin: "4INS",
  antibody: "1HZH",
  immunoglobulin: "1HZH",
  igg: "1HZH",
  sjogren: "1HZH",
  mhc1: "1HSA",
  mhc2: "1DLH",
  tnf: "1TNF",
  interleukin: "1ALU",
  complement: "2A73",
  dna: "1BNA",
  gpcr: "2RH1",
  beta2: "2RH1",
  atpase: "3B8E",
  sodium_channel: "4EKW",
  potassium_channel: "1BL8",
  achr: "2BG9",
  gaba_a: "6HUP",
  dopamine_d2: "6CM4",
  ache: "1B41",
  spike: "6VXX",
  hiv_protease: "1HSG",
  hemagglutinin: "1RUZ",
  lactamase: "1BTL",
  pbp: "1QMF",
  lysozyme: "1LYZ",
  ubiquitin: "1UBQ",
  myoglobin: "1MBN",
  collagen: "1BKV",
  p53: "1TUP",
  egfr: "1M17",
  her2: "1N8Z",
  kras: "4OBE",
  brca1: "1JM7",
  vegf: "1VPF",
  thrombin: "1PPB",
  fibrinogen: "3GHG",
  ace: "1O86",
  glucagon: "4L6R",
  thyroid_receptor: "1BSX",
  glucocorticoid: "1M2Z",
  hmg_coa: "1HWK",
  "cox-2": "5IKR",
  cox2: "5IKR",
  cyp3a4: "1TQN",
  ace2: "1R42",
  albumin: "1AO6",
  troponin: "1J1E",
  actin: "1ATN",
  kinesin: "1BG2",
  rhodopsin: "1F88",
  cytochrome: "1HRC",
  pepsin: "4PEP",
  trypsin: "1TRN",
  amylase: "1HNY",
  ribosome: "4V5D",
};

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 60;
const proteinCache = new Map<
  string,
  { payload: Protein3DResponse; ts: number }
>();

function setProteinCache(key: string, payload: Protein3DResponse) {
  if (proteinCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = proteinCache.keys().next().value;
    if (oldest) proteinCache.delete(oldest);
  }
  proteinCache.set(key, { payload, ts: Date.now() });
}

async function resolvePdbIdFromQuery(query: string): Promise<string | null> {
  const lower = query.toLowerCase();
  for (const [k, pdbId] of Object.entries(CURATED_PROTEIN_PDB)) {
    if (lower.includes(k)) return pdbId;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch("https://search.rcsb.org/rcsbsearch/v2/query", {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        query: {
          type: "terminal",
          service: "full_text",
          parameters: { value: query },
        },
        return_type: "entry",
        request_options: { paginate: { start: 0, rows: 1 } },
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      result_set?: Array<{ identifier?: string }>;
    };
    const top = data.result_set?.[0]?.identifier;
    return top && /^[A-Z0-9]{4}$/i.test(top) ? top.toUpperCase() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

interface SsRange {
  chainId: string;
  start: number;
  end: number;
  ss: SecondaryStructureCode;
}

function parsePdbText(pdbId: string, text: string): Protein3DResponse | null {
  const lines = text.split(/\r?\n/);
  const titleParts: string[] = [];
  const ssRanges: SsRange[] = [];

  const chainPoints = new Map<string, ProteinChainPoint[]>();
  const rawLigands: ProteinLigandAtom[] = [];
  let modelEnded = false;

  for (const line of lines) {
    if (modelEnded) break;
    const rec = line.slice(0, 6).trim();

    if (rec === "ENDMDL") {
      modelEnded = true;
      continue;
    }

    if (rec === "TITLE") {
      const part = line.slice(10).trim();
      if (part) titleParts.push(part);
      continue;
    }

    if (rec === "HELIX") {
      const chainId = (line.slice(19, 20).trim() || "A").toUpperCase();
      const start = parseInt(line.slice(21, 25).trim(), 10);
      const end = parseInt(line.slice(33, 37).trim(), 10);
      if (Number.isFinite(start) && Number.isFinite(end)) {
        ssRanges.push({ chainId, start, end, ss: "H" });
      }
      continue;
    }

    if (rec === "SHEET") {
      const chainId = (line.slice(21, 22).trim() || "A").toUpperCase();
      const start = parseInt(line.slice(22, 26).trim(), 10);
      const end = parseInt(line.slice(33, 37).trim(), 10);
      if (Number.isFinite(start) && Number.isFinite(end)) {
        ssRanges.push({ chainId, start, end, ss: "S" });
      }
      continue;
    }

    if (rec === "ATOM") {
      const atomName = line.slice(12, 16).trim();
      if (atomName !== "CA" && atomName !== "C4'" && atomName !== "P") continue;
      const altLoc = line.slice(16, 17).trim();
      if (altLoc && altLoc !== "A") continue;

      const chainId = (line.slice(21, 22).trim() || "A").toUpperCase();
      const resSeq = parseInt(line.slice(22, 26).trim(), 10) || 0;
      const x = parseFloat(line.slice(30, 38).trim());
      const y = parseFloat(line.slice(38, 46).trim());
      const z = parseFloat(line.slice(46, 54).trim());
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;

      let list = chainPoints.get(chainId);
      if (!list) {
        list = [];
        chainPoints.set(chainId, list);
      }
      list.push({ x, y, z, ss: "C", resSeq });
      continue;
    }

    if (rec === "HETATM" && rawLigands.length < 320) {
      const resName = line.slice(17, 20).trim();
      if (!resName || resName === "HOH" || resName === "WAT" || resName === "DOD") {
        continue;
      }
      const x = parseFloat(line.slice(30, 38).trim());
      const y = parseFloat(line.slice(38, 46).trim());
      const z = parseFloat(line.slice(46, 54).trim());
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
      const elemRaw = line.slice(76, 78).trim() || line.slice(12, 14).replace(/[^A-Za-z]/g, "");
      const element = elemRaw
        ? elemRaw[0].toUpperCase() + elemRaw.slice(1).toLowerCase()
        : "C";
      rawLigands.push({ resName, element, x, y, z });
    }
  }

  // Assign secondary structure codes to backbone points
  for (const [chainId, pts] of chainPoints.entries()) {
    const ranges = ssRanges.filter((r) => r.chainId === chainId);
    for (const pt of pts) {
      for (const r of ranges) {
        if (pt.resSeq >= r.start && pt.resSeq <= r.end) {
          pt.ss = r.ss;
          break;
        }
      }
    }
  }

  // Compute global centroid
  let sumX = 0;
  let sumY = 0;
  let sumZ = 0;
  let count = 0;
  for (const pts of chainPoints.values()) {
    for (const p of pts) {
      sumX += p.x;
      sumY += p.y;
      sumZ += p.z;
      count++;
    }
  }
  if (count === 0) return null;

  const cx = sumX / count;
  const cy = sumY / count;
  const cz = sumZ / count;

  // Downsample proportionally if backbone exceeds 1200 points
  const stride = count > 1200 ? Math.ceil(count / 1200) : 1;
  const chains: ProteinChainData[] = [];
  for (const [id, pts] of chainPoints.entries()) {
    const sampled = pts
      .filter((_, idx) => stride === 1 || idx % stride === 0 || idx === pts.length - 1)
      .map((p) => ({
        x: Number((p.x - cx).toFixed(3)),
        y: Number((p.y - cy).toFixed(3)),
        z: Number((p.z - cz).toFixed(3)),
        ss: p.ss,
        resSeq: p.resSeq,
      }));
    if (sampled.length >= 2) {
      chains.push({ id, points: sampled });
    }
  }

  if (chains.length === 0) return null;

  const ligStride = rawLigands.length > 160 ? Math.ceil(rawLigands.length / 160) : 1;
  const ligands: ProteinLigandAtom[] = rawLigands
    .filter((_, idx) => idx % ligStride === 0)
    .slice(0, 160)
    .map((l) => ({
      resName: l.resName,
      element: l.element,
      x: Number((l.x - cx).toFixed(3)),
      y: Number((l.y - cy).toFixed(3)),
      z: Number((l.z - cz).toFixed(3)),
    }));

  const rawTitle = titleParts.join(" ").replace(/\s+/g, " ").trim();
  return {
    pdbId,
    title: rawTitle || `RCSB Structure ${pdbId}`,
    chains,
    ligands,
  };
}

export async function GET(req: NextRequest) {
  const access = await getWhiteboardAccess();
  if (!access.allowed) {
    return NextResponse.json(
      { error: "Whiteboard is currently locked." },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  const cacheControl =
    access.mode === "public" ? "public, max-age=86400" : "private, max-age=86400";

  const rawPdb = (req.nextUrl.searchParams.get("pdb") || "").trim().toUpperCase();
  const rawQuery = (req.nextUrl.searchParams.get("query") || "").trim();

  if (rawPdb && !/^[A-Z0-9]{4}$/.test(rawPdb)) {
    return NextResponse.json(
      { error: "Provide a valid 4-character ?pdb= code." },
      { status: 400 }
    );
  }
  if (!rawPdb && (!rawQuery || rawQuery.length > 80)) {
    return NextResponse.json(
      { error: "Provide ?pdb=<code> or ?query=<protein name>." },
      { status: 400 }
    );
  }

  const pdbId = rawPdb || (await resolvePdbIdFromQuery(rawQuery));
  if (!pdbId) {
    return NextResponse.json(
      { error: `Could not find a PDB entry matching "${rawQuery}".` },
      { status: 404 }
    );
  }

  const cached = proteinCache.get(pdbId);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return NextResponse.json(cached.payload, {
      status: 200,
      headers: { "Cache-Control": cacheControl },
    });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(`https://files.rcsb.org/view/${pdbId}.pdb`, {
      signal: controller.signal,
      headers: { Accept: "text/plain" },
    });
    if (!res.ok) {
      return NextResponse.json(
        { error: `RCSB PDB ${pdbId} returned ${res.status}.` },
        { status: 404 }
      );
    }
    const text = await res.text();
    const parsed = parsePdbText(pdbId, text);
    if (!parsed) {
      return NextResponse.json(
        { error: `PDB ${pdbId} contained no backbone coordinates.` },
        { status: 422 }
      );
    }

    setProteinCache(pdbId, parsed);
    return NextResponse.json(parsed, {
      status: 200,
      headers: { "Cache-Control": cacheControl },
    });
  } catch {
    return NextResponse.json(
      { error: `Timed out loading RCSB PDB ${pdbId}.` },
      { status: 504 }
    );
  } finally {
    clearTimeout(timeout);
  }
}
