// @vitest-environment jsdom
import React from "react";
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";

vi.mock("next/image", () => ({
  default: ({
    src,
    alt,
    className,
  }: {
    src: string;
    alt: string;
    className?: string;
    fill?: boolean;
    unoptimized?: boolean;
    priority?: boolean;
    sizes?: string;
    onError?: () => void;
  }) => <img src={src} alt={alt} className={className} />,
}));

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
    div: ({
      children,
      className,
    }: {
      children?: React.ReactNode;
      className?: string;
      [key: string]: unknown;
    }) => <div className={className}>{children}</div>,
  },
  AnimatePresence: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
}));

import { HeroSlideshow } from "./HeroSlideshow";

describe("HeroSlideshow performance & composited animations", () => {
  let observerCallback: ((entries: Array<{ isIntersecting: boolean }>) => void) | null = null;
  let disconnectSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    observerCallback = null;
    disconnectSpy = vi.fn();

    class MockIntersectionObserver {
      constructor(cb: (entries: Array<{ isIntersecting: boolean }>) => void) {
        observerCallback = cb;
      }
      observe = vi.fn();
      disconnect = disconnectSpy;
      unobserve = vi.fn();
    }

    vi.stubGlobal("IntersectionObserver", MockIntersectionObserver);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function triggerIntersecting(isIntersecting: boolean) {
    act(() => {
      observerCallback?.([{ isIntersecting }]);
    });
  }

  it("does NOT auto-advance slides when outside the viewport", () => {
    render(<HeroSlideshow />);

    // Initial slide is 01 / 05 ("Building Load & Phase Balancing")
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe(
      "Building Load & Phase Balancing"
    );

    act(() => {
      vi.advanceTimersByTime(18000);
    });

    // Still slide 0 because it has not entered the viewport
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe(
      "Building Load & Phase Balancing"
    );
  });

  it("starts auto-advancing when intersecting and pauses when leaving viewport", () => {
    render(<HeroSlideshow />);

    triggerIntersecting(true);

    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe(
      "Cable Schedule & Voltage Drop Sizing"
    );

    triggerIntersecting(false);

    act(() => {
      vi.advanceTimersByTime(12000);
    });
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe(
      "Cable Schedule & Voltage Drop Sizing"
    );
  });

  it("allows manual tab switching even while out of viewport", () => {
    render(<HeroSlideshow />);
    fireEvent.click(screen.getByRole("button", { name: /Cable Schedule/i }));
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe(
      "Cable Schedule & Voltage Drop Sizing"
    );
  });

  it("uses GPU-composited transform: scaleX on progress bar and avoids transition-all", () => {
    const { container } = render(<HeroSlideshow />);
    const progressBar = container.querySelector(
      '[data-testid="slideshow-progress-bar"]'
    ) as HTMLElement | null;

    expect(progressBar).not.toBeNull();
    expect(progressBar?.style.transform).toBe("scaleX(0.2)");
    expect(progressBar?.style.width).toBe("");
    expect(progressBar?.className).not.toContain("transition-all");

    const source = fs.readFileSync(path.resolve(__dirname, "HeroSlideshow.tsx"), "utf8");
    expect(source).not.toContain("transition-all");
  });

  it("sets prefetch={false} on the slide CTA Link", () => {
    const { container } = render(<HeroSlideshow />);
    const ctaLink = container.querySelector('a[href="/calculator"]');
    expect(ctaLink).not.toBeNull();
    expect(ctaLink?.getAttribute("data-prefetch")).toBe("false");
  });

  it("gives every button an accessible name and switches slides via Previous/Next controls", () => {
    const { container } = render(<HeroSlideshow />);

    const buttons = Array.from(container.querySelectorAll("button"));
    expect(buttons.length).toBeGreaterThan(0);
    for (const btn of buttons) {
      const accessibleName = (
        btn.getAttribute("aria-label") ||
        btn.getAttribute("title") ||
        btn.textContent ||
        ""
      ).trim();
      expect(accessibleName.length).toBeGreaterThan(0);
    }

    const prevButton = screen.getByRole("button", { name: /Previous slide/i });
    const pauseButton = screen.getByRole("button", { name: /Pause Slideshow/i });
    const nextButton = screen.getByRole("button", { name: /Next slide/i });

    expect(prevButton).toBeInTheDocument();
    expect(pauseButton).toBeInTheDocument();
    expect(nextButton).toBeInTheDocument();

    fireEvent.click(nextButton);
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe(
      "Cable Schedule & Voltage Drop Sizing"
    );

    fireEvent.click(prevButton);
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe(
      "Building Load & Phase Balancing"
    );
  });
});
