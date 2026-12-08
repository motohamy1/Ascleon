export interface PdfTextItem {
  str?: string;
  hasEOL?: boolean;
  transform?: number[];
  height?: number;
}

export interface PdfOutlineEntry {
  title: string;
  pageNumber: number;
  level: number;
}

/**
 * Reconstructs line breaks, paragraph gaps, and multi-column/heading separation
 * from pdfjs-dist `page.getTextContent().items` instead of collapsing everything
 * into a flat space-joined string.
 */
export function extractStructuredPageText(items: ReadonlyArray<PdfTextItem>): string {
  if (!Array.isArray(items) || items.length === 0) return "";

  const lines: string[] = [];
  let currentLine = "";
  let prevY: number | null = null;
  let prevHeight = 12;
  let prevEndX: number | null = null;

  const flushLine = (addBlankLine = false) => {
    const trimmed = currentLine.replace(/[ \t]+/g, " ").trim();
    if (trimmed) {
      lines.push(trimmed);
    }
    if (addBlankLine && lines.length > 0 && lines[lines.length - 1] !== "") {
      lines.push("");
    }
    currentLine = "";
  };

  for (const item of items) {
    const rawStr = typeof item?.str === "string" ? item.str : "";
    const transform = Array.isArray(item?.transform) ? item.transform : undefined;
    const y: number | null =
      typeof transform?.[5] === "number" ? transform[5] : prevY;
    const x = typeof transform?.[4] === "number" ? transform[4] : null;
    const itemHeight =
      typeof item?.height === "number" && item.height > 0
        ? item.height
        : typeof transform?.[3] === "number" && Math.abs(transform[3]) > 0
          ? Math.abs(transform[3])
          : prevHeight;

    if (prevY !== null && y !== null) {
      const dy = Math.abs(y - prevY);
      const lineStep = Math.max(4, Math.min(prevHeight, itemHeight) * 0.55);
      const paraStep = Math.max(14, Math.max(prevHeight, itemHeight) * 1.65);

      if (dy > paraStep) {
        flushLine(true);
        prevEndX = null;
      } else if (dy > lineStep) {
        flushLine(false);
        prevEndX = null;
      }
    }

    if (rawStr) {
      const piece = rawStr;
      if (!currentLine) {
        currentLine = piece.trimStart();
      } else {
        const endsWithSpace = /\s$/.test(currentLine);
        const startsWithSpace = /^\s/.test(piece);
        // Check if there is a wide horizontal gap (column/table cell separator)
        const wideHorizontalGap =
          x !== null && prevEndX !== null && x - prevEndX > Math.max(18, itemHeight * 1.4);

        if (wideHorizontalGap && !endsWithSpace) {
          currentLine += "  " + piece.trimStart();
        } else if (endsWithSpace || startsWithSpace) {
          currentLine += piece;
        } else {
          currentLine += " " + piece;
        }
      }

      if (x !== null) {
        // Approximate end X for gap detection when width isn't provided
        const approxCharW = Math.max(3, itemHeight * 0.45);
        prevEndX = x + piece.length * approxCharW;
      }
    }

    if (item?.hasEOL) {
      flushLine(false);
      prevEndX = null;
    }

    if (y !== null) prevY = y;
    if (itemHeight > 0) prevHeight = itemHeight;
  }

  flushLine(false);

  return lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Resolves a PDF document's native outline/bookmarks into 1-based page-anchored entries
 * (up to depth 2), deduplicated and sorted in reading order.
 */
export async function resolvePdfOutline(pdfDocument: {
  numPages: number;
  getOutline: () => Promise<any[] | null>;
  getDestination: (dest: string) => Promise<any[] | null>;
  getPageIndex: (ref: any) => Promise<number>;
}): Promise<PdfOutlineEntry[]> {
  try {
    const rawOutline = await pdfDocument.getOutline();
    if (!Array.isArray(rawOutline) || rawOutline.length === 0) return [];

    const resolved: PdfOutlineEntry[] = [];
    const seen = new Set<string>();

    const walk = async (nodes: any[], level: number) => {
      if (!Array.isArray(nodes) || level > 2) return;
      for (const node of nodes) {
        const title = typeof node?.title === "string" ? node.title.replace(/\s+/g, " ").trim() : "";
        if (title && title.length >= 2 && node?.dest) {
          try {
            const destArray =
              typeof node.dest === "string"
                ? await pdfDocument.getDestination(node.dest)
                : Array.isArray(node.dest)
                  ? node.dest
                  : null;
            const ref = destArray?.[0];
            if (ref !== undefined && ref !== null) {
              const pageIdx =
                typeof ref === "number" ? ref : await pdfDocument.getPageIndex(ref);
              const pageNumber = pageIdx + 1;
              if (
                Number.isFinite(pageNumber) &&
                pageNumber >= 1 &&
                pageNumber <= pdfDocument.numPages
              ) {
                const key = `${pageNumber}|${title.toLowerCase()}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  resolved.push({ title: title.slice(0, 120), pageNumber, level });
                }
              }
            }
          } catch {
            // Skip unresolvable bookmark target
          }
        }
        if (Array.isArray(node?.items) && node.items.length > 0 && level < 2) {
          await walk(node.items, level + 1);
        }
      }
    };

    await walk(rawOutline, 0);
    resolved.sort((a, b) => a.pageNumber - b.pageNumber || a.level - b.level);
    return resolved;
  } catch {
    return [];
  }
}
