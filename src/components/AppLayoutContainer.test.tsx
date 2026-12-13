// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";

vi.mock("@/components/Sidebar", () => ({
  default: () => <aside data-testid="sidebar" />,
}));
vi.mock("@/components/TopHeader", () => ({
  TopHeader: () => <header data-testid="header" />,
}));
vi.mock("@/components/OnboardingTour", () => ({
  OnboardingTour: () => null,
}));
vi.mock("@/components/FeedbackFloatingButton", () => ({
  FeedbackFloatingButton: () => <button type="button">Feedback</button>,
}));
vi.mock("@/i18n", () => ({
  useTranslation: () => ({
    t: (_k: string, d?: string) => d || _k,
    isRtl: false,
  }),
}));

import { AppLayoutContainer } from "./AppLayoutContainer";

describe("AppLayoutContainer floating dock layout stability", () => {
  beforeEach(() => {
    const store: Record<string, string> = {};
    const storageMock = {
      getItem: (k: string) => (k in store ? store[k] : null),
      setItem: (k: string, v: string) => {
        store[k] = String(v);
      },
      removeItem: (k: string) => {
        delete store[k];
      },
      clear: () => {
        for (const k of Object.keys(store)) delete store[k];
      },
      key: () => null,
      length: 0,
    };
    vi.stubGlobal("localStorage", storageMock);
    Object.defineProperty(window, "localStorage", {
      value: storageMock,
      writable: true,
      configurable: true,
    });
  });

  it("positions #procal-qa-trigger-slot absolutely with w-max so portaling QA trigger causes zero dock CLS", () => {
    const { container } = render(
      <AppLayoutContainer>
        <div>Child</div>
      </AppLayoutContainer>
    );

    const dock = container.querySelector("#procal-floating-dock");
    const qaSlot = container.querySelector("#procal-qa-trigger-slot");

    expect(dock).not.toBeNull();
    expect(qaSlot).not.toBeNull();
    expect(qaSlot?.className).toContain("absolute");
    expect(qaSlot?.className).toContain("w-max");
    expect(qaSlot?.className).not.toContain("contents");
  });
});
