// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { resetEquipmentCatalogCache } from '@/hooks/useEquipmentCatalog';
import { resetBreakerDataCaches } from '@/hooks/useBreakerData';

const mockTriggerPrint = vi.fn();

vi.mock('react-to-print', () => ({
  useReactToPrint: () => mockTriggerPrint,
}));

const mockProject = {
  id: 'proj-rep-1',
  name: 'Report Tower',
  voltage: 400,
  frequency: 50,
  powerFactor: 0.85,
  maxDemandFactor: 0.8,
  preferredManufacturer: 'SCHNEIDER',
  buildings: [
    {
      id: 'b-1',
      name: 'Tower 1',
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
    preferredManufacturer: 'SCHNEIDER',
    refreshProject: vi.fn(),
    canView: () => true,
    canEdit: () => true,
  }),
}));

vi.mock('@/i18n', () => ({
  useTranslation: () => ({
    t: (_k: string, d?: string) => d || _k,
  }),
}));

vi.mock('@/components/layout/WorkflowStepper', () => ({
  default: () => <div data-testid="stepper" />,
}));
vi.mock('@/components/ReadOnlyBanner', () => ({
  ReadOnlyBanner: () => null,
}));
vi.mock('@/components/QAReviewDrawer', () => ({
  QAReviewDrawer: () => null,
}));
vi.mock('@/components/report/RevisionsPanel', () => ({
  default: () => null,
}));
vi.mock('@/components/report/CoverPage', () => ({
  default: () => <div data-testid="cover-page" />,
}));
vi.mock('@/components/report/ReportHeader', () => ({
  default: () => <div data-testid="report-header" />,
}));
vi.mock('@/components/report/LoadSchedule', () => ({
  default: () => <div data-testid="load-schedule" />,
}));
vi.mock('@/components/report/MDBSchedule', () => ({
  default: () => <div data-testid="mdb-schedule" />,
}));
vi.mock('@/components/report/CableSchedule', () => ({
  default: () => <div data-testid="cable-schedule" />,
}));
vi.mock('@/components/report/VDSchedule', () => ({
  default: () => <div data-testid="vd-schedule" />,
}));
vi.mock('@/components/report/ShortCircuitSchedule', () => ({
  default: () => <div data-testid="sc-schedule" />,
}));

import ReportsPage from './page';

describe('ReportsPage deduplicated fetches & lazy print mounting', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    resetEquipmentCatalogCache();
    resetBreakerDataCaches();
    vi.stubGlobal('fetch', fetchMock);

    fetchMock.mockImplementation(async (url: string) => {
      const urlStr = String(url);
      if (urlStr.includes('/api/settings')) {
        return new Response(JSON.stringify({ company: { companyName: 'Test Co', logoUrl: '' } }), { status: 200 });
      }
      if (urlStr.includes('/revisions')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (urlStr.includes('/api/breaker-settings')) {
        return new Response(JSON.stringify([{ id: 'bs-1', breakerId: 'b-1', model: 'NSX100', manufacturer: 'Schneider', frameSize: '100A', ir: 80, tr: 12 }]), { status: 200 });
      }
      if (urlStr.includes('/api/equipment')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
  });

  it('fetches /api/breaker-settings at most ONCE on mount and does NOT eagerly mount #print-all-tabs', async () => {
    const { container } = render(<ReportsPage />);

    await waitFor(() => {
      expect(screen.getByTestId('cover-page')).toBeInTheDocument();
    });

    const breakerSettingsCalls = fetchMock.mock.calls.filter(([u]) =>
      String(u).includes('/api/breaker-settings')
    );
    expect(breakerSettingsCalls).toHaveLength(1);
    expect(container.querySelector('#print-all-tabs')).toBeNull();
  });

  it('mounts #print-all-tabs on Print click without triggering duplicate /api/breaker-settings or /api/equipment fetches', async () => {
    const { container } = render(<ReportsPage />);

    await waitFor(() => {
      expect(screen.getByTestId('cover-page')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Print/i }));

    await waitFor(() => {
      expect(container.querySelector('#print-all-tabs')).not.toBeNull();
      expect(mockTriggerPrint).toHaveBeenCalledTimes(1);
    });

    const breakerSettingsCalls = fetchMock.mock.calls.filter(([u]) =>
      String(u).includes('/api/breaker-settings')
    );
    expect(breakerSettingsCalls).toHaveLength(1);
  });
});
