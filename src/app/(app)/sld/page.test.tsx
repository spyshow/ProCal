// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const { mockGenerateSLD, mockGenerateSLDPages } = vi.hoisted(() => ({
  mockGenerateSLD: vi.fn(() => 'mock-overview-dsl'),
  mockGenerateSLDPages: vi.fn(() => [
    { id: 'page-1', title: 'Floor 1', floors: 'Floor 1', dsl: 'mock-page-1-dsl' },
  ]),
}));

vi.mock('@/lib/sld/generator', () => ({
  generateSLD: mockGenerateSLD,
  generateSLDPages: mockGenerateSLDPages,
  resolveBreakerRating: vi.fn(() => 63),
}));

vi.mock('schematex/react', () => ({
  SchematexDiagram: ({ dsl }: { dsl: string }) => <div data-testid="schematex-diagram">{dsl}</div>,
}));

vi.mock('schematex', () => ({
  render: vi.fn(() => '<svg />'),
}));

vi.mock('@/components/ReadOnlyBanner', () => ({
  ReadOnlyBanner: () => null,
}));
vi.mock('@/components/QAReviewDrawer', () => ({
  QAReviewDrawer: () => null,
}));

vi.mock('@/i18n', () => ({
  useTranslation: () => ({
    t: (_k: string, d?: string) => d || _k,
    isRtl: false,
  }),
}));

const mockProject = {
  id: 'proj-sld-1',
  name: 'SLD Tower',
  voltage: 400,
  frequency: 50,
  powerFactor: 0.85,
  maxDemandFactor: 0.8,
  buildings: [
    {
      id: 'b-1',
      name: 'Main Tower',
      floors: 1,
      floorDesigns: [],
      buildingLoads: [],
    },
  ],
  apartmentTemplates: [],
  loadLibraryItems: [],
};

vi.mock('@/context/ProjectContext', () => ({
  useProject: () => ({
    selectedProjectId: mockProject.id,
    selectedProject: mockProject,
    loading: false,
    canView: () => true,
    canEdit: () => true,
  }),
}));

import SLDPage, { repositionSldLabels } from './page';

describe('SLDPage performance & responsive inspector layout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(window, 'innerWidth', {
      writable: true,
      configurable: true,
      value: 1280,
    });
  });

  it('defers full generateSLD overview computation on initial riser view', () => {
    render(<SLDPage />);
    expect(mockGenerateSLDPages).toHaveBeenCalledTimes(1);
    expect(mockGenerateSLD).not.toHaveBeenCalled();
  });

  it('starts with right inspector panel collapsed below 1440px and expands on toggle click', () => {
    const { container } = render(<SLDPage />);
    const inspector = container.querySelector('[data-testid="sld-inspector"]');
    expect(inspector).toHaveAttribute('data-inspector-collapsed', 'true');

    const expandBtn = screen.getByTitle(/Expand Inspector/i);
    fireEvent.click(expandBtn);

    expect(inspector).toHaveAttribute('data-inspector-collapsed', 'false');
    expect(screen.getByText(/Properties Inspector/i)).toBeInTheDocument();
  });

  it('repositionSldLabels batches all getBBox() reads before performing any setAttribute() writes', () => {
    const ops: string[] = [];

    const makeText = (label: string, x: number, y: number) => ({
      textContent: label,
      getBBox: () => {
        ops.push(`read:${label}`);
        return { x, y, width: 20, height: 10 };
      },
      getAttribute: (name: string) => (name === 'y' ? String(y) : '0'),
      setAttribute: (name: string, _val: string) => {
        ops.push(`write:${label}:${name}`);
      },
    });

    const mcbLine = {
      getAttribute: (name: string) =>
        ({ x1: '100', y1: '100', x2: '120', y2: '120' }[name] ?? '0'),
    };

    const fakeTexts = [
      makeText('Wf1a', 110, 110),
      makeText('F1-A', 110, 110),
      makeText('63A', 110, 120),
    ];

    const fakeSvg = {
      querySelectorAll: (selector: string) => {
        if (selector === 'text') return fakeTexts;
        if (selector === 'line') return [mcbLine];
        return [];
      },
    } as unknown as SVGSVGElement;

    repositionSldLabels(fakeSvg);

    const firstWriteIdx = ops.findIndex((o) => o.startsWith('write:'));
    const lastReadIdx = ops.reduce((acc, o, idx) => (o.startsWith('read:') ? idx : acc), -1);

    expect(firstWriteIdx).toBeGreaterThan(-1);
    expect(lastReadIdx).toBeGreaterThan(-1);
    expect(lastReadIdx).toBeLessThan(firstWriteIdx);
  });

  it('uses high-contrast light drawing-sheet surface on .sld-canvas-wrapper for dark diagram titles', () => {
    const { container } = render(<SLDPage />);
    const wrapper = container.querySelector('.sld-canvas-wrapper');
    expect(wrapper).not.toBeNull();
    expect(wrapper?.className).toContain('bg-white');
    expect(wrapper?.className).toContain('text-slate-900');
  });
});
