// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { render, act } from "@testing-library/react";
import { LetsReplayAnalytics } from "./LetsReplayAnalytics";

describe("LetsReplayAnalytics Component", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    vi.useFakeTimers();
    document.head.innerHTML = "";
    document.body.innerHTML = "";
    Object.defineProperty(document, "readyState", {
      value: "complete",
      configurable: true,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    process.env = originalEnv;
  });

  it("emits nothing during SSR so it does not compete with critical rendering", () => {
    delete process.env.NEXT_PUBLIC_LETSREPLAY_SITE_ID;
    const html = renderToStaticMarkup(<LetsReplayAnalytics />);
    expect(html).toBe("");
  });

  it("defers tracker script injection until after page load and idle callback/timeout", () => {
    delete process.env.NEXT_PUBLIC_LETSREPLAY_SITE_ID;
    render(<LetsReplayAnalytics />);

    // Not injected synchronously on mount
    expect(document.querySelector('script[src="https://letsreplay.co/tracker.js"]')).toBeNull();

    act(() => {
      vi.advanceTimersByTime(2500);
    });

    const script = document.querySelector('script[src="https://letsreplay.co/tracker.js"]') as HTMLScriptElement | null;
    expect(script).not.toBeNull();
    expect(script?.async).toBe(true);
    expect(script?.dataset.siteId).toBe("efe6746d9ec74f9e90f31b94bb6540c3");
  });

  it("uses requestIdleCallback when available and custom site ID when provided", () => {
    process.env.NEXT_PUBLIC_LETSREPLAY_SITE_ID = "custom-site-12345";
    let idleCb: (() => void) | null = null;
    const requestIdleCallback = vi.fn((cb: () => void) => {
      idleCb = cb;
      return 1;
    });
    const cancelIdleCallback = vi.fn();
    vi.stubGlobal("requestIdleCallback", requestIdleCallback);
    vi.stubGlobal("cancelIdleCallback", cancelIdleCallback);

    render(<LetsReplayAnalytics />);
    expect(requestIdleCallback).toHaveBeenCalledTimes(1);
    expect(document.querySelector('script[src="https://letsreplay.co/tracker.js"]')).toBeNull();

    act(() => {
      idleCb?.();
    });

    const script = document.querySelector('script[src="https://letsreplay.co/tracker.js"]') as HTMLScriptElement | null;
    expect(script).not.toBeNull();
    expect(script?.dataset.siteId).toBe("custom-site-12345");
  });

  it("injects nothing when NEXT_PUBLIC_LETSREPLAY_SITE_ID is explicitly empty (e.g. in dev)", () => {
    process.env.NEXT_PUBLIC_LETSREPLAY_SITE_ID = "";
    render(<LetsReplayAnalytics />);

    act(() => {
      vi.advanceTimersByTime(5000);
    });

    expect(document.querySelector('script[src="https://letsreplay.co/tracker.js"]')).toBeNull();
  });

  it("does not append duplicate tracker scripts if one is already present", () => {
    delete process.env.NEXT_PUBLIC_LETSREPLAY_SITE_ID;
    const existing = document.createElement("script");
    existing.src = "https://letsreplay.co/tracker.js";
    document.body.appendChild(existing);

    render(<LetsReplayAnalytics />);
    act(() => {
      vi.advanceTimersByTime(5000);
    });

    expect(document.querySelectorAll('script[src="https://letsreplay.co/tracker.js"]')).toHaveLength(1);
  });
});

describe("RootLayout font preloading & analytics placement", () => {
  it("disables preload on rubikArabic and moves LetsReplayAnalytics out of <head>", () => {
    const layoutSource = fs.readFileSync(path.resolve(__dirname, "../app/layout.tsx"), "utf8");
    expect(layoutSource).toMatch(/rubikArabic\s*=\s*Rubik\(\{[\s\S]*?preload:\s*false/);
    const headMatch = layoutSource.match(/<head>([\s\S]*?)<\/head>/);
    expect(headMatch?.[1]).not.toContain("<LetsReplayAnalytics");
    expect(layoutSource).toContain("<LetsReplayAnalytics />");
  });
});

describe("next.config.ts Content Security Policy", () => {
  it("includes letsreplay.co in CSP and excludes Microsoft Clarity", async () => {
    const nextConfig = (await import("../../next.config")).default;
    const headers = await nextConfig.headers!();
    const globalHeaderRule = headers.find((h) => h.source === "/:path*");
    expect(globalHeaderRule).toBeDefined();

    const csp = globalHeaderRule?.headers.find((h) => h.key === "Content-Security-Policy");
    expect(csp).toBeDefined();
    const cspValue = csp?.value || "";

    // Allows letsreplay
    expect(cspValue).toContain("https://letsreplay.co");
    expect(cspValue).toContain("https://*.letsreplay.co");

    // Removes clarity & bing
    expect(cspValue).not.toContain("clarity.ms");
    expect(cspValue).not.toContain("c.bing.com");
  });
});
