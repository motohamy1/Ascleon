import React from "react";
import { describe, expect, it } from "vitest";
import { renderBidiNodes } from "@/components/ui/BiDiText";

function extractBdiStrings(node: React.ReactNode): string[] {
  if (!Array.isArray(node)) return [];
  const out: string[] = [];
  for (const child of node) {
    if (React.isValidElement(child) && child.type === "bdi") {
      const props = child.props as { dir?: string; children?: React.ReactNode };
      expect(props.dir).toBe("ltr");
      out.push(String(props.children));
    }
  }
  return out;
}

describe("BiDiText clinical math & operator isolation", () => {
  it("isolates PaO2 < 92% as a single atomic LTR run inside Arabic prose", () => {
    const nodes = renderBidiNodes("لو لقيت PaO2 < 92% لازم تحويل فوري");
    const runs = extractBdiStrings(nodes);
    expect(runs).toContain("PaO₂ < 92%");
  });

  it("isolates Diastolic BP <= 60 mmHg and AMTS <= 8/10 without flipping operators", () => {
    const nodes = renderBidiNodes(
      "خد بالك إن Diastolic BP <= 60 mmHg أو AMTS <= 8/10 بياخد نقطة"
    );
    const runs = extractBdiStrings(nodes);
    expect(runs).toContain("Diastolic BP <= 60 mmHg");
    expect(runs).toContain("AMTS <= 8/10");
  });

  it("isolates leading comparison operators and ranges like CRP 20–100 mg/L", () => {
    const nodes = renderBidiNodes(
      "لو CRP < 20 mg/L متديش، ولو CRP 20–100 mg/L أو >= 100 mg/L"
    );
    const runs = extractBdiStrings(nodes);
    expect(runs).toContain("CRP < 20 mg/L");
    expect(runs).toContain("CRP 20–100 mg/L");
    expect(runs).toContain(">= 100 mg/L");
  });

  it("isolates Unicode <= / >= symbols (≤, ≥)", () => {
    const nodes = renderBidiNodes("التنفس RR ≥ 30/min والضغط SBP ≤ 90 mmHg");
    const runs = extractBdiStrings(nodes);
    expect(runs).toContain("RR ≥ 30/min");
    expect(runs).toContain("SBP ≤ 90 mmHg");
  });
});
