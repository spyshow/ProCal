// @vitest-environment jsdom
import React from "react";
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, act } from "@testing-library/react";
import { NyyCablePathway } from "./NyyCablePathway";
import { PricingCablePathway } from "./PricingCablePathway";

function appendAnchor(id: string, top: number, left = 200) {
  const el = document.createElement("div");
  el.id = id;
  el.getBoundingClientRect = () =>
    ({
      top,
      left,
      right: left + 20,
      bottom: top + 20,
      width: 20,
      height: 20,
      x: left,
      y: top,
      toJSON: () => ({}),
    }) as DOMRect;
  document.body.appendChild(el);
  return el;
}

describe("Cable Pathways SMIL animation & transition hygiene", () => {
  let reducedMotionMatches = false;

  beforeEach(() => {
    vi.useFakeTimers();
    reducedMotionMatches = false;
    document.body.innerHTML = "";

    appendAnchor("building-cable-origin", 480, 900);
    appendAnchor("pg48-cable-inlet", 1200, 700);
    appendAnchor("panel-cable-outlet", 1800, 120);
    appendAnchor("pricing-cable-inlet", 2400, 700);

    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: query.includes("prefers-reduced-motion") ? reducedMotionMatches : false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }))
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  it("defers SMIL <animateMotion> particles until scroll and avoids transition-all", () => {
    const nyy = render(<NyyCablePathway />);
    const pricing = render(<PricingCablePathway />);

    act(() => {
      vi.advanceTimersByTime(1500);
    });

    // Cable paths render without SMIL animateMotion loops running on initial cold load
    expect(nyy.container.querySelectorAll("svg path").length).toBeGreaterThan(0);
    expect(pricing.container.querySelectorAll("svg path").length).toBeGreaterThan(0);
    expect(nyy.container.querySelectorAll("animateMotion")).toHaveLength(0);
    expect(pricing.container.querySelectorAll("animateMotion")).toHaveLength(0);

    const nyySrc = fs.readFileSync(path.resolve(__dirname, "NyyCablePathway.tsx"), "utf8");
    const pricingSrc = fs.readFileSync(path.resolve(__dirname, "PricingCablePathway.tsx"), "utf8");
    expect(nyySrc).not.toContain("transition-all");
    expect(pricingSrc).not.toContain("transition-all");

    // Scrolling mounts the 3 phase pulse particles on each pathway
    act(() => {
      window.dispatchEvent(new Event("scroll"));
    });

    expect(nyy.container.querySelectorAll("animateMotion")).toHaveLength(3);
    expect(pricing.container.querySelectorAll("animateMotion")).toHaveLength(3);
  });

  it("keeps <animateMotion> unmounted on scroll when prefers-reduced-motion: reduce is active", () => {
    reducedMotionMatches = true;
    const nyy = render(<NyyCablePathway />);
    const pricing = render(<PricingCablePathway />);

    act(() => {
      vi.advanceTimersByTime(1500);
      window.dispatchEvent(new Event("scroll"));
    });

    expect(nyy.container.querySelectorAll("animateMotion")).toHaveLength(0);
    expect(pricing.container.querySelectorAll("animateMotion")).toHaveLength(0);
  });
});
