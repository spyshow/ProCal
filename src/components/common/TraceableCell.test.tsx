// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { renderToString, renderToStaticMarkup } from "react-dom/server";
import { render } from "@testing-library/react";
import { TraceableCell } from "./TraceableCell";
import { runInStaticReportMode, isStaticReportMode } from "./static-report-mode";
import type { TraceDefinition } from "@/lib/calculations/trace-engine";

vi.mock("@/i18n", () => ({
  useTranslation: () => ({
    t: (_k: string, d?: string) => d || _k,
  }),
}));

const mockTrace = (): TraceDefinition => ({
  title: "Test Trace",
  metric: "Design Current",
  resultValue: "25.0",
  resultUnit: "A",
  standardCitation: "IEC 60364",
  steps: [],
  parameters: [],
});

describe("TraceableCell hydration & static report rendering", () => {
  it("renders matching <div role='button'> markup under SSR renderToString and client render", () => {
    const ssrHtml = renderToString(
      <TraceableCell getTrace={mockTrace}>25.0 A</TraceableCell>
    );
    expect(ssrHtml).toMatch(/^<div\b/);
    expect(ssrHtml).toContain('role="button"');
    expect(ssrHtml).toContain("25.0 A");

    const { container } = render(
      <TraceableCell getTrace={mockTrace}>25.0 A</TraceableCell>
    );
    expect(container.firstElementChild?.tagName).toBe("DIV");
    expect(container.firstElementChild?.getAttribute("role")).toBe("button");
  });

  it("renders plain <span> without role='button' inside runInStaticReportMode and resets afterwards", () => {
    expect(isStaticReportMode()).toBe(false);

    const staticHtml = runInStaticReportMode(() =>
      renderToStaticMarkup(
        <TraceableCell getTrace={mockTrace} className="extra">
          25.0 A
        </TraceableCell>
      )
    );

    expect(isStaticReportMode()).toBe(false);
    expect(staticHtml).toBe('<span class="traceable-cell extra">25.0 A</span>');
    expect(staticHtml).not.toContain('role="button"');

    // Resets even when callback throws
    expect(() =>
      runInStaticReportMode(() => {
        throw new Error("boom");
      })
    ).toThrow("boom");
    expect(isStaticReportMode()).toBe(false);
  });

  it("avoids non-composited transition-all on TraceableCellClient", () => {
    const { container } = render(
      <TraceableCell getTrace={mockTrace}>25.0 A</TraceableCell>
    );
    expect(container.firstElementChild?.className).not.toContain("transition-all");
  });
});
