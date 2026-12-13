// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { IsometricBuilding } from './IsometricBuilding';
import { SimpleElectricPanel } from './SimpleElectricPanel';

vi.mock('@/i18n', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback?: string) => fallback ?? _key,
    isRtl: false,
    locale: 'en',
  }),
}));

describe('Landing decorative components idle animations', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders IsometricBuilding without indefinite SVG <animate> loops and marks SVG aria-hidden', () => {
    const { container } = render(<IsometricBuilding />);
    const svg = container.querySelector('svg');

    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelectorAll('animate, animateMotion, animateTransform').length).toBe(0);
  });

  it('renders SimpleElectricPanel children without continuous animate-pulse or animate-ping', () => {
    const { container } = render(
      <SimpleElectricPanel>
        <div>Panel Body</div>
      </SimpleElectricPanel>
    );

    expect(screen.getByText('Panel Body')).toBeTruthy();
    expect(container.querySelectorAll('.animate-pulse, .animate-ping').length).toBe(0);
  });
});
