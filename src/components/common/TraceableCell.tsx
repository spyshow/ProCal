import React from "react";
import type { TraceDefinition } from "@/lib/calculations/trace-engine";
import { TraceableCellClient } from "./TraceableCellClient";
import { isStaticReportMode } from "./static-report-mode";

export interface TraceableCellProps {
  children: React.ReactNode;
  getTrace: () => TraceDefinition;
  className?: string;
  badgePosition?: "top-right" | "inline";
  title?: string;
}

/**
 * Isomorphic TraceableCell component:
 * - During static HTML/PDF report rendering (runInStaticReportMode) or when Client
 *   Reference proxy is non-callable in pure server bundles, renders plain children
 *   without running client-side hooks.
 * - During normal SSR and in the browser, renders identical TraceableCellClient
 *   markup so React hydration matches without Error #418.
 */
export function TraceableCell(props: TraceableCellProps) {
  if (isStaticReportMode() || typeof TraceableCellClient !== "function") {
    return <span className={`traceable-cell ${props.className || ""}`}>{props.children}</span>;
  }
  return <TraceableCellClient {...props} />;
}
