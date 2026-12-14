// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';

const mockMutateProject = vi.fn();
const mockRefreshProject = vi.fn();
let mockProject: any = null;
let mockCanEdit = true;

vi.mock('@/context/ProjectContext', () => ({
  useProject: () => ({
    selectedProjectId: mockProject?.id ?? 'proj-1',
    selectedProject: mockProject,
    loading: false,
    refreshProject: mockRefreshProject,
    mutateProject: mockMutateProject,
    isQA: false,
    canView: () => true,
    canEdit: () => mockCanEdit,
    currentMemberRole: 'ENGINEER',
  }),
}));

vi.mock('@/i18n', () => ({
  useTranslation: () => ({
    t: (_k: string, d?: string) => d || _k,
    isRtl: false,
  }),
}));

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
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

const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);

describe('CalculatorPage - Editable Load Name', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCanEdit = true;
    mockProject = {
      id: 'proj-1',
      name: 'Test Project',
      voltage: 400,
      frequency: 50,
      powerFactor: 0.85,
      maxDemandFactor: 0.8,
      buildings: [
        {
          id: 'bldg-1',
          name: 'Main Building',
          buildingLoads: [],
          floorDesigns: [
            {
              id: 'fd-1',
              floorNumber: 1,
              name: 'Floor 1',
              items: [
                {
                  id: 'item-1',
                  name: 'Apartment 101',
                  type: 'APARTMENT',
                  calculatedConnectedLoad: 15,
                  calculatedMaxDemand: 10,
                  calculatedCurrent: 21.7,
                  assignedPhase: 1,
                  apartmentTemplate: {
                    id: 'tpl-1',
                    name: '2BR Standard',
                    phases: 1,
                  },
                },
              ],
            },
          ],
        },
      ],
    };

    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      const urlStr = String(url);
      if (urlStr.includes('/api/floor-items/item-1') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body));
        return new Response(JSON.stringify({ id: 'item-1', ...body }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
  });

  async function renderPage() {
    const Page = (await import('./page')).default;
    return render(<Page />);
  }

  it('allows renaming a load directly from the table and sends PATCH request', async () => {
    mockMutateProject.mockImplementation((updater) => {
      mockProject = updater(mockProject);
    });

    await renderPage();

    // Floor accordion starts collapsed, click Floor 1 header to expand
    const floorHeader = screen.getByText('F1');
    fireEvent.click(floorHeader);

    // Initial name should be visible
    await waitFor(() => {
      expect(screen.getByText('Apartment 101')).toBeInTheDocument();
    });

    // Click edit button for the load name
    const editBtn = screen.getByTitle('Edit load name');
    fireEvent.click(editBtn);

    // Input field should now be present with current name
    const input = screen.getByDisplayValue('Apartment 101');
    expect(input).toBeInTheDocument();

    // Change the name to "Penthouse Suite"
    fireEvent.change(input, { target: { value: 'Penthouse Suite' } });

    // Submit the form
    const saveBtn = screen.getByTitle('Save');
    fireEvent.click(saveBtn);

    // Assert API call
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/floor-items/item-1',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ name: 'Penthouse Suite' }),
        })
      );
    });

    // Assert mutateProject updated context and UI updated optimistically
    expect(mockMutateProject).toHaveBeenCalled();
    expect(screen.getByText('Penthouse Suite')).toBeInTheDocument();
  });

  it('cancels renaming when pressing Escape or clicking Cancel', async () => {
    await renderPage();

    const floorHeader = screen.getByText('F1');
    fireEvent.click(floorHeader);

    await waitFor(() => {
      expect(screen.getByText('Apartment 101')).toBeInTheDocument();
    });

    const editBtn = screen.getByTitle('Edit load name');
    fireEvent.click(editBtn);

    const input = screen.getByDisplayValue('Apartment 101');
    fireEvent.change(input, { target: { value: 'Draft Name' } });

    // Press Escape
    fireEvent.keyDown(input, { key: 'Escape' });

    // Name should remain Apartment 101, no PATCH call made
    expect(screen.getByText('Apartment 101')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(
      expect.stringContaining('/api/floor-items/item-1'),
      expect.anything()
    );
  });

  it('renders name as static text without edit affordance when isReadOnly is true', async () => {
    mockCanEdit = false;

    await renderPage();

    const floorHeader = screen.getByText('F1');
    fireEvent.click(floorHeader);

    await waitFor(() => {
      expect(screen.getByText('Apartment 101')).toBeInTheDocument();
    });

    expect(screen.queryByTitle('Edit load name')).not.toBeInTheDocument();
    expect(screen.queryByTitle('Click to rename')).not.toBeInTheDocument();
  });
});

describe('CalculatorPage - Accessibility', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCanEdit = true;
    mockProject = {
      id: 'proj-1',
      name: 'Test Project',
      voltage: 400,
      frequency: 50,
      powerFactor: 0.85,
      maxDemandFactor: 0.8,
      apartmentTemplates: [
        {
          id: 'tpl-1',
          name: '2BR Standard',
          phases: 1,
          rooms: [{ id: 'r-1', name: 'Living', area: 20, hasAc: false, acBtu: null, loadDensity: 20, connectedLoad: 400 }],
        },
      ],
      loadLibraryItems: [],
      buildings: [
        {
          id: 'bldg-1',
          name: 'Main Building',
          buildingLoads: [],
          floorDesigns: [
            {
              id: 'fd-1',
              floorNumber: 1,
              name: 'Floor 1',
              items: [
                {
                  id: 'item-1',
                  name: 'Apartment 101',
                  type: 'APARTMENT',
                  calculatedConnectedLoad: 15,
                  calculatedMaxDemand: 10,
                  calculatedCurrent: 21.7,
                  assignedPhase: 1,
                  apartmentTemplate: {
                    id: 'tpl-1',
                    name: '2BR Standard',
                    phases: 1,
                  },
                },
              ],
            },
          ],
        },
      ],
    };
  });

  async function renderPage() {
    const Page = (await import('./page')).default;
    return render(<Page />);
  }

  it('uses an h2 for Per-Phase Balance heading (no skipped heading levels after h1)', async () => {
    await renderPage();
    expect(
      screen.getByRole('heading', { level: 2, name: /per-phase balance/i })
    ).toBeInTheDocument();
  });

  it('gives the row delete button an accessible name and avoids empty th headers', async () => {
    const { container } = await renderPage();
    fireEvent.click(screen.getByText('F1'));

    await waitFor(() => {
      expect(screen.getByText('Apartment 101')).toBeInTheDocument();
    });

    expect(
      screen.getByRole('button', { name: /delete apartment 101/i })
    ).toBeInTheDocument();

    const headers = Array.from(container.querySelectorAll('table th'));
    expect(headers.length).toBeGreaterThan(0);
    for (const th of headers) {
      expect(th.textContent?.trim().length).toBeGreaterThan(0);
    }
  });

  it('associates Add Item form labels with their inputs/selects', async () => {
    await renderPage();
    fireEvent.click(screen.getByText('F1'));
    fireEvent.click(screen.getByRole('button', { name: /add item/i }));

    expect(screen.getByLabelText(/^type$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/name \/ label/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^template$/i)).toBeInTheDocument();
  });
});

describe('CalculatorPage - Bundle hygiene (no motion-icons-react)', () => {
  it('does not import MotionIcon or motion-icons-react in calculator page', () => {
    const pageSource = fs.readFileSync(path.resolve(__dirname, 'page.tsx'), 'utf8');
    expect(pageSource).not.toMatch(/MotionIcon|motion-icons-react/);
  });

  it('does not import motion-icons-react/style.css in globals.css', () => {
    const cssSource = fs.readFileSync(path.resolve(__dirname, '../../globals.css'), 'utf8');
    expect(cssSource).not.toContain('motion-icons-react/style.css');
  });

  it('avoids non-composited transition-all across calculator page and floating dock triggers', () => {
    const pageSource = fs.readFileSync(path.resolve(__dirname, 'page.tsx'), 'utf8');
    const feedbackSource = fs.readFileSync(
      path.resolve(__dirname, '../../../components/FeedbackFloatingButton.tsx'),
      'utf8'
    );
    const qaDrawerSource = fs.readFileSync(
      path.resolve(__dirname, '../../../components/QAReviewDrawer.tsx'),
      'utf8'
    );

    expect(pageSource).not.toContain('transition-all');
    expect(feedbackSource).not.toContain('transition-all');
    expect(qaDrawerSource).not.toContain('transition-all');
  });
});

describe('CalculatorPage - kVA Unit Consistency Regression', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCanEdit = true;
    mockProject = {
      id: 'proj-kva',
      name: '4-Building Residential Complex',
      voltage: 400,
      frequency: 50,
      powerFactor: 0.85,
      maxDemandFactor: 0.8,
      apartmentTemplates: [
        {
          id: 'tpl-3br',
          name: 'Standard 3BR Floor Apartment',
          phases: 1,
          rooms: [{ id: 'r-1', name: 'All', area: 119.5, hasAc: false, acBtu: null, loadDensity: 221.62, connectedLoad: 26484 }],
        },
      ],
      loadLibraryItems: [],
      buildings: [
        {
          id: 'bldg-1',
          name: 'Building 1',
          buildingLoads: [
            {
              id: 'bl-lift',
              buildingId: 'bldg-1',
              quantity: 1,
              loadLibraryItem: {
                id: 'lib-lift',
                name: 'Passenger Lift',
                category: 'OTHER',
                power: 7.5,
                voltage: 400,
                phase: 3,
                powerFactor: 0.85,
                demandFactor: 1.0,
                quantity: 1,
                runningCurrent: 12.74,
              },
            },
          ],
          floorDesigns: [
            {
              id: 'fd-1',
              floorNumber: 1,
              name: 'F1',
              items: [
                {
                  id: 'apt-1',
                  name: 'Standard 3BR Floor Apartment - 1',
                  type: 'APARTMENT',
                  calculatedConnectedLoad: 26.484,
                  calculatedMaxDemand: 13.242,
                  calculatedCurrent: 57.34,
                  assignedPhase: 1,
                  apartmentTemplate: {
                    id: 'tpl-3br',
                    name: 'Standard 3BR Floor Apartment',
                    phases: 1,
                    rooms: [{ id: 'r-1', name: 'All', area: 119.5, hasAc: false, acBtu: null, loadDensity: 221.62, connectedLoad: 26484 }],
                  },
                },
                {
                  id: 'apt-2',
                  name: 'Standard 3BR Floor Apartment - 2',
                  type: 'APARTMENT',
                  calculatedConnectedLoad: 26.484,
                  calculatedMaxDemand: 13.242,
                  calculatedCurrent: 57.34,
                  assignedPhase: 2,
                  apartmentTemplate: {
                    id: 'tpl-3br',
                    name: 'Standard 3BR Floor Apartment',
                    phases: 1,
                    rooms: [{ id: 'r-1', name: 'All', area: 119.5, hasAc: false, acBtu: null, loadDensity: 221.62, connectedLoad: 26484 }],
                  },
                },
              ],
            },
          ],
        },
      ],
    };
  });

  it('displays Load (kVA), Demand (kVA), and exact kVA totals without double PF division', async () => {
    const Page = (await import('./page')).default;
    render(<Page />);

    // Building connected = 2*26.484 + 7.5/0.85 = 52.968 + 8.8235 = 61.79 -> 61.8 kVA (NOT 71.1 kVA)
    expect(screen.getByText('61.8 kVA')).toBeInTheDocument();
    // Building max demand = 2*13.242 + 8.8235 = 35.31 -> 35.3 kVA (shown in summary card and Total kVA card)
    expect(screen.getAllByText('35.3 kVA').length).toBeGreaterThanOrEqual(1);
    // Floor summary header shows 53.0 kVA connected / 26.5 kVA demand (NOT 62.3 kVA / 31.2 kVA)
    expect(screen.getByText(/53\.0 kVA/)).toBeInTheDocument();
    expect(screen.getByText(/26\.5 kVA/)).toBeInTheDocument();

    // Expand F1 and verify table headers are kVA (not kW)
    fireEvent.click(screen.getByText('F1'));
    await waitFor(() => {
      expect(screen.getByText('Load (kVA)')).toBeInTheDocument();
    });
    expect(screen.getByText('Demand (kVA)')).toBeInTheDocument();
    expect(screen.queryByText('Load (kW)')).not.toBeInTheDocument();
    expect(screen.queryByText('Demand (kW)')).not.toBeInTheDocument();
  });

  it('keeps circuits count nowrap inside a wrapping floor header row so text never collides with Demand', async () => {
    const Page = (await import('./page')).default;
    render(<Page />);

    const circuitsText = screen.getByText(/2\s+items/i);
    expect(circuitsText.className).toContain('whitespace-nowrap');
    expect(circuitsText.closest('div.flex.flex-wrap')).not.toBeNull();
  });
});
