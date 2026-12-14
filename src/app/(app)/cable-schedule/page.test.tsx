// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

let mockProject: any = null;

vi.mock('@/context/ProjectContext', () => ({
  useProject: () => ({
    selectedProjectId: mockProject?.id ?? null,
    selectedProject: mockProject,
    loading: false,
    refreshProject: vi.fn(),
    mutateProject: vi.fn(),
    canView: () => true,
    canEdit: () => true,
  }),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/cable-schedule',
  useRouter: () => ({ push: vi.fn() }),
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

import CableSchedulePage from './page';
import MethodSelector from '@/components/MethodSelector';

describe('CableSchedulePage performance & default building scoping', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockProject = {
      id: 'proj-multi',
      name: 'Multi Tower Complex',
      voltage: 400,
      frequency: 50,
      powerFactor: 0.85,
      maxDemandFactor: 0.8,
      calculationStandard: 'IEC',
      maxVoltageDropLighting: 3,
      maxVoltageDropPower: 5,
      buildings: [
        {
          id: 'bldg-1',
          name: 'Tower One',
          floors: 1,
          incomerCableLength: 20,
          floorDesigns: [
            {
              id: 'fd-1',
              floorNumber: 1,
              hasFloorSubPanels: false,
              items: [
                {
                  id: 'item-b1-1',
                  name: 'Apt 1A',
                  type: 'APARTMENT',
                  quantity: 1,
                  calculatedCurrent: 32,
                  calculatedConnectedLoad: 12,
                  calculatedMaxDemand: 8,
                  cableSize: '10 mm²',
                  breakerSize: '40A',
                  voltageDrop: 1.1,
                },
              ],
            },
          ],
          buildingLoads: [],
        },
        {
          id: 'bldg-2',
          name: 'Tower Two',
          floors: 1,
          incomerCableLength: 25,
          floorDesigns: [
            {
              id: 'fd-2',
              floorNumber: 1,
              hasFloorSubPanels: false,
              items: [
                {
                  id: 'item-b2-1',
                  name: 'Apt 2A',
                  type: 'APARTMENT',
                  quantity: 1,
                  calculatedCurrent: 25,
                  calculatedConnectedLoad: 10,
                  calculatedMaxDemand: 7,
                  cableSize: '6 mm²',
                  breakerSize: '32A',
                  voltageDrop: 1.4,
                },
              ],
            },
          ],
          buildingLoads: [],
        },
      ],
    };
  });

  it('defaults to the first building on multi-building projects and switches cleanly to All Buildings or Building 2', async () => {
    render(<CableSchedulePage />);

    // Only Tower One's Floor 1 group (`Wf1a`) should mount initially (2 rows: Incomer + F1-A)
    await waitFor(() => {
      expect(screen.getByText('W_MDB')).toBeInTheDocument();
      expect(screen.getByText('Wf1a')).toBeInTheDocument();
    });
    expect(screen.queryByText(/Tower Two — Main Incomer/)).not.toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument(); // Total Cables card = 2 for Tower One only

    // Clicking All Buildings shows both towers (4 cables total)
    fireEvent.click(screen.getByRole('button', { name: /All Buildings/i }));
    await waitFor(() => {
      expect(screen.getByText(/Tower One — Main Incomer/)).toBeInTheDocument();
      expect(screen.getByText(/Tower Two — Main Incomer/)).toBeInTheDocument();
      expect(screen.getByText('4')).toBeInTheDocument();
    });

    // Clicking Tower Two shows only Tower Two (2 cables)
    fireEvent.click(screen.getByRole('button', { name: 'Tower Two' }));
    await waitFor(() => {
      expect(screen.queryByText(/Tower One — Main Incomer/)).not.toBeInTheDocument();
      expect(screen.getByText('2')).toBeInTheDocument();
    });
  });

  it('MethodSelector keeps dropdown unmounted until opened', () => {
    render(<MethodSelector value="C" onChange={vi.fn()} compact standard="IEC" />);

    expect(screen.queryByText(/IEC 60364-5-52 Installation Methods/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByText(/IEC 60364-5-52 Installation Methods/i)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Search by method number/i)).toBeInTheDocument();
  });
});
