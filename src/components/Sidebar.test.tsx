// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";

vi.mock("next/link", () => ({
  default: ({
    href,
    prefetch,
    children,
    ...rest
  }: {
    href: string;
    prefetch?: boolean;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/calculator",
}));

vi.mock("@/context/ProjectContext", () => ({
  useProject: () => ({
    selectedProject: { id: "proj-1", name: "Tower Alpha" },
    canView: () => true,
  }),
}));

vi.mock("@/context/SidebarContext", () => ({
  useSidebar: () => ({
    isCollapsed: false,
    toggleSidebar: vi.fn(),
  }),
}));

vi.mock("@/i18n", () => ({
  useTranslation: () => ({
    t: (_k: string, d?: string) => d || _k,
    isRtl: false,
  }),
}));

import Sidebar from "./Sidebar";
import WorkflowStepper from "./layout/WorkflowStepper";

describe("Sidebar & WorkflowStepper performance and accessibility", () => {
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

  it("sets prefetch={false} on all Sidebar links and avoids non-composited transition-all", () => {
    const { container } = render(<Sidebar />);
    const links = Array.from(container.querySelectorAll("a"));
    expect(links.length).toBeGreaterThan(10);

    for (const link of links) {
      expect(link.getAttribute("data-prefetch")).toBe("false");
      expect(link.className).not.toContain("transition-all");
    }

    const projectsLink = container.querySelector('a[data-tour="tour-projects"]');
    expect(projectsLink).not.toBeNull();
    expect(projectsLink?.className).not.toContain("transition-all");

    const aside = container.querySelector("aside");
    expect(aside?.className).not.toContain("transition-all");
  });

  it("provides an explicit aria-label on the selected project collapse/expand button", () => {
    const { container } = render(<Sidebar />);
    const btn = container.querySelector('button[aria-expanded]');
    expect(btn).not.toBeNull();
    expect(btn).toHaveAttribute("aria-label");
    expect(btn?.getAttribute("aria-label")?.trim().length).toBeGreaterThan(0);
  });

  it("sets prefetch={false} and avoids transition-all on WorkflowStepper links", () => {
    const { container } = render(<WorkflowStepper currentStep={1} />);
    const links = Array.from(container.querySelectorAll("a"));
    expect(links.length).toBe(8);

    for (const link of links) {
      expect(link.getAttribute("data-prefetch")).toBe("false");
      expect(link.className).not.toContain("transition-all");
    }
  });

  it("avoids continuous animate-pulse animations inside the rendered Sidebar", () => {
    const { container } = render(<Sidebar />);
    expect(container.querySelector(".animate-pulse")).toBeNull();
  });

  it("renders selected project name cleanly truncated without clipping marquee animation", () => {
    const { container } = render(<Sidebar />);
    expect(container.querySelector(".animate-sidebar-marquee")).toBeNull();
    const projectLabel = container.querySelector('[data-tour="selected-project-nav"] a .sidebar-item-label');
    expect(projectLabel).not.toBeNull();
    expect(projectLabel?.className).toContain("truncate");
  });
});
