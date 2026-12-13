// @vitest-environment jsdom
import React from "react";
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi } from "vitest";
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

vi.mock("@/i18n", () => ({
  useTranslation: () => ({
    t: (_k: string, d?: string) => d || _k,
    isRtl: false,
  }),
}));

vi.mock("framer-motion", () => ({
  motion: {
    div: ({ children, className }: { children?: React.ReactNode; className?: string }) => (
      <div className={className}>{children}</div>
    ),
    h1: ({ children, className }: { children?: React.ReactNode; className?: string }) => (
      <h1 className={className}>{children}</h1>
    ),
    p: ({ children, className }: { children?: React.ReactNode; className?: string }) => (
      <p className={className}>{children}</p>
    ),
  },
}));

vi.mock("@/components/IsometricBuilding", () => ({
  IsometricBuilding: () => <div data-testid="isometric-building" />,
}));
vi.mock("@/components/NyyCablePathway", () => ({
  NyyCablePathway: () => <div data-testid="nyy-cable" />,
}));
vi.mock("@/components/PricingCablePathway", () => ({
  PricingCablePathway: () => <div data-testid="pricing-cable" />,
}));
vi.mock("@/components/HeroSlideshow", () => ({
  HeroSlideshow: () => <div data-testid="hero-slideshow" />,
}));
vi.mock("@/components/SimpleElectricPanel", () => ({
  SimpleElectricPanel: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/PricingSection", () => ({
  PricingSection: () => <div data-testid="pricing-section" />,
}));
vi.mock("@/components/LanguageSelector", () => ({
  LanguageSelector: () => <div data-testid="lang-selector" />,
}));
vi.mock("@/components/ThemeSelector", () => ({
  ThemeSelector: () => <div data-testid="theme-selector" />,
}));
vi.mock("@/components/brand/ProCalLogo", () => ({
  ProCalLogo: () => <span data-testid="procal-logo" />,
}));

import Home from "./page";

describe("Landing page (/) prefetch & animation hygiene", () => {
  it("sets prefetch={false} on every Link so /dashboard 307 redirect, /login, and /tools are not prefetched eagerly", () => {
    const { container } = render(<Home />);
    const links = Array.from(container.querySelectorAll("a[data-prefetch]"));
    expect(links.length).toBeGreaterThanOrEqual(15);

    for (const link of links) {
      expect(link.getAttribute("data-prefetch")).toBe("false");
    }
  });

  it("avoids animate-pulse in the above-the-fold hero badge", () => {
    const pageSource = fs.readFileSync(path.resolve(__dirname, "page.tsx"), "utf8");
    expect(pageSource).not.toContain("animate-pulse");
  });
});
