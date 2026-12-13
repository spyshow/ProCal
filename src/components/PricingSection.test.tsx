// @vitest-environment jsdom
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { PricingSection } from './PricingSection';

afterEach(() => {
  cleanup();
});

vi.mock('@/i18n', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback?: string) => fallback ?? _key,
    isRtl: false,
    locale: 'en',
  }),
}));

describe('PricingSection — Feasab-style Credit Packs', () => {
  it('renders the 3 one-off credit packs ($49, $99, $249) with /billing?credits=1|3|10 links', () => {
    const { container } = render(<PricingSection />);

    expect(screen.getAllByText('Single Project').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('3 Projects').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('10 Projects').length).toBeGreaterThanOrEqual(1);

    expect(screen.getByText('3 projects • $33 a project • save 33%')).toBeTruthy();
    expect(screen.getByText('10 projects • $25 a project • save 49%')).toBeTruthy();

    const hrefs = Array.from(container.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/billing?credits=1');
    expect(hrefs).toContain('/billing?credits=3');
    expect(hrefs).toContain('/billing?credits=10');
  });

  it('renders the side-by-side comparison table and interactive FAQ accordion', () => {
    render(<PricingSection />);

    expect(screen.getByText('Everything side by side')).toBeTruthy();
    expect(screen.getByText('Price per project')).toBeTruthy();
    expect(screen.getByText('Automatic renewal')).toBeTruthy();

    // First FAQ question is open by default
    expect(
      screen.getByText(/One credit unlocks one complete electrical engineering project in ProCal/i)
    ).toBeTruthy();

    // Click second FAQ question to expand it
    const q2Btn = screen.getByRole('button', { name: /Do packs renew automatically\?/i });
    fireEvent.click(q2Btn);
    expect(
      screen.getByText(/Every credit pack is a one-off purchase with zero recurring billing/i)
    ).toBeTruthy();
  });

  it('gives Buy the pack links distinct accessible names containing the pack context', () => {
    const { container } = render(<PricingSection />);

    const billingLinks = Array.from(container.querySelectorAll('a[href^="/billing?credits="]'));
    const pack3CardLink = billingLinks.find((a) => a.getAttribute('href') === '/billing?credits=3');
    const pack10CardLink = billingLinks.find((a) => a.getAttribute('href') === '/billing?credits=10');

    expect(pack3CardLink).toBeTruthy();
    expect(pack10CardLink).toBeTruthy();

    const name3 = (pack3CardLink?.textContent || '').trim();
    const name10 = (pack10CardLink?.textContent || '').trim();

    expect(name3).toContain('Buy the pack');
    expect(name3).toContain('3 Projects');
    expect(name10).toContain('Buy the pack');
    expect(name10).toContain('10 Projects');
    expect(name3).not.toBe(name10);
  });

  it('removes continuous idle pulse/ping animations and transition-all from PricingSection', () => {
    const { container } = render(<PricingSection />);

    expect(container.querySelectorAll('.animate-pulse, .animate-ping').length).toBe(0);
    expect(container.querySelectorAll(':not(button).transition-all').length).toBe(0);

    const source = fs.readFileSync(path.resolve(__dirname, 'PricingSection.tsx'), 'utf8');
    expect(source).not.toContain('animate-pulse');
    expect(source).not.toContain('animate-ping');
    expect(source).not.toContain('transition-all');
  });
});
