// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ProjectProvider, useProject } from "./ProjectContext";
import { hydrateProjectRelations } from "@/lib/project-relations";
import type { Project } from "@/types";

function makeProject(id: string, name: string): Project {
  return {
    id,
    name,
    voltage: 400,
    frequency: 50,
    powerFactor: 0.85,
    maxDemandFactor: 0.8,
    preferredManufacturer: "SCHNEIDER",
    buildings: [],
    apartmentTemplates: [],
    loadLibraryItems: [],
    country: "UAE",
    calculationStandard: "IEC",
    maxVoltageDropLighting: 3,
    maxVoltageDropPower: 5,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    currentMemberRole: "PROJECT_MANAGER",
    isOwner: true,
  } as unknown as Project;
}

function Probe() {
  const { selectedProjectId, selectedProject, loading, selectProject } = useProject();
  return (
    <div>
      <span data-testid="proj-id">{selectedProjectId ?? "none"}</span>
      <span data-testid="proj-name">{selectedProject?.name ?? "none"}</span>
      <span data-testid="loading">{String(loading)}</span>
      <button type="button" onClick={() => selectProject("proj-2")}>
        Select 2
      </button>
      <button type="button" onClick={() => selectProject(null)}>
        Clear
      </button>
    </div>
  );
}

describe("ProjectContext SSR hydration & cookie sync", () => {
  let mockStorage: Record<string, string>;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockStorage = {};
    const storageMock = {
      getItem: vi.fn((k: string) => (k in mockStorage ? mockStorage[k] : null)),
      setItem: vi.fn((k: string, v: string) => {
        mockStorage[k] = String(v);
      }),
      removeItem: vi.fn((k: string) => {
        delete mockStorage[k];
      }),
      clear: vi.fn(() => {
        mockStorage = {};
      }),
      key: vi.fn(),
      length: 0,
    };
    vi.stubGlobal("localStorage", storageMock);
    Object.defineProperty(window, "localStorage", {
      value: storageMock,
      writable: true,
      configurable: true,
    });
    document.cookie = "procal_selected_project_id=; path=/; max-age=0";

    fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => makeProject("proj-2", "Project Two"),
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  it("immediately exposes initialProject without triggering a redundant mount fetch", () => {
    const initial = makeProject("proj-1", "Hydrated Tower");
    render(
      <ProjectProvider initialProject={initial}>
        <Probe />
      </ProjectProvider>
    );

    expect(screen.getByTestId("proj-id").textContent).toBe("proj-1");
    expect(screen.getByTestId("proj-name").textContent).toBe("Hydrated Tower");
    expect(screen.getByTestId("loading").textContent).toBe("false");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("syncs localStorage and procal_selected_project_id cookie on selectProject and clear", async () => {
    const initial = makeProject("proj-1", "Hydrated Tower");
    render(
      <ProjectProvider initialProject={initial}>
        <Probe />
      </ProjectProvider>
    );

    fireEvent.click(screen.getByText("Select 2"));

    await waitFor(() => {
      expect(screen.getByTestId("proj-id").textContent).toBe("proj-2");
      expect(screen.getByTestId("proj-name").textContent).toBe("Project Two");
    });

    expect(mockStorage["selected_project_id"]).toBe("proj-2");
    expect(document.cookie).toContain("procal_selected_project_id=proj-2");
    expect(fetchMock).toHaveBeenCalledWith("/api/projects/proj-2");

    fireEvent.click(screen.getByText("Clear"));
    expect(screen.getByTestId("proj-id").textContent).toBe("none");
    expect(mockStorage["selected_project_id"]).toBeUndefined();
    expect(document.cookie).not.toContain("procal_selected_project_id=proj-2");
  });

  it("syncs cookie and fetches project when initialProject is null and localStorage has selected_project_id", async () => {
    mockStorage["selected_project_id"] = "proj-2";

    render(
      <ProjectProvider initialProject={null}>
        <Probe />
      </ProjectProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("proj-name").textContent).toBe("Project Two");
    });

    expect(document.cookie).toContain("procal_selected_project_id=proj-2");
    expect(fetchMock).toHaveBeenCalledWith("/api/projects/proj-2");
  });

  it("re-links slim initialProject floor items and building loads from top-level apartmentTemplates and loadLibraryItems", () => {
    const templateObj = {
      id: "tpl-1",
      name: "Type A",
      phases: 1,
      rooms: [{ id: "r-1", type: "LIVING_ROOM", name: "Living", area: 25, hasAc: true, acBtu: 18000, loadDensity: 20, connectedLoad: 2500 }],
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    const libraryObj = {
      id: "lib-1",
      name: "Lift 15kW",
      category: "Elevator",
      power: 15,
      voltage: 400,
      phase: 3,
      powerFactor: 0.85,
      demandFactor: 1,
      quantity: 1,
      runningCurrent: 25.5,
      projectId: "proj-slim",
    };
    const inlineLibraryObj = { ...libraryObj, id: "lib-inline", name: "Inline Chiller" };

    const slimProject = {
      ...makeProject("proj-slim", "Slim Tower"),
      apartmentTemplates: [templateObj],
      loadLibraryItems: [libraryObj],
      buildings: [
        {
          id: "b-1",
          name: "Tower 1",
          floors: 1,
          serviceFloors: 0,
          apartmentsPerFloor: 1,
          supplyVoltage: "400",
          earthingSystem: "TN-S",
          lightningProtection: false,
          floorDesigns: [
            {
              id: "fd-1",
              floorNumber: 1,
              hasFloorSubPanels: false,
              items: [
                {
                  id: "fi-1",
                  name: "Apt 101",
                  type: "APARTMENT",
                  apartmentTemplateId: "tpl-1",
                  loadLibraryItemId: null,
                  calculatedConnectedLoad: 2.5,
                  calculatedMaxDemand: 1.5,
                  calculatedCurrent: 6.5,
                  breakerSize: "16A",
                  cableSize: "2.5 mm²",
                  voltageDrop: 1.2,
                },
                {
                  id: "fi-2",
                  name: "Floor Lift",
                  type: "LOAD_LIBRARY",
                  apartmentTemplateId: null,
                  loadLibraryItemId: "lib-1",
                  calculatedConnectedLoad: 15,
                  calculatedMaxDemand: 15,
                  calculatedCurrent: 25.5,
                  breakerSize: "32A",
                  cableSize: "6 mm²",
                  voltageDrop: 1.5,
                },
              ],
            },
          ],
          buildingLoads: [
            {
              id: "bl-1",
              buildingId: "b-1",
              loadLibraryItemId: "lib-1",
              loadLibraryItem: null,
              quantity: 1,
            },
            {
              id: "bl-2",
              buildingId: "b-1",
              loadLibraryItemId: "lib-inline",
              loadLibraryItem: inlineLibraryObj,
              quantity: 1,
            },
          ],
        },
      ],
    } as unknown as Project;

    // Null-safe helper check
    expect(hydrateProjectRelations(null)).toBeNull();

    function RelationProbe() {
      const { selectedProject } = useProject();
      const b = selectedProject?.buildings?.[0];
      return (
        <div>
          <span data-testid="fi1-tpl">{b?.floorDesigns?.[0]?.items?.[0]?.apartmentTemplate?.name ?? "none"}</span>
          <span data-testid="fi1-rooms">{String(b?.floorDesigns?.[0]?.items?.[0]?.apartmentTemplate?.rooms?.length ?? 0)}</span>
          <span data-testid="fi2-lib">{b?.floorDesigns?.[0]?.items?.[1]?.loadLibraryItem?.name ?? "none"}</span>
          <span data-testid="bl1-lib">{b?.buildingLoads?.[0]?.loadLibraryItem?.name ?? "none"}</span>
          <span data-testid="bl2-lib">{b?.buildingLoads?.[1]?.loadLibraryItem?.name ?? "none"}</span>
        </div>
      );
    }

    render(
      <ProjectProvider initialProject={slimProject}>
        <RelationProbe />
      </ProjectProvider>
    );

    expect(screen.getByTestId("fi1-tpl").textContent).toBe("Type A");
    expect(screen.getByTestId("fi1-rooms").textContent).toBe("1");
    expect(screen.getByTestId("fi2-lib").textContent).toBe("Lift 15kW");
    expect(screen.getByTestId("bl1-lib").textContent).toBe("Lift 15kW");
    expect(screen.getByTestId("bl2-lib").textContent).toBe("Inline Chiller");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("exposes initialProjects immediately and refreshes via GET /api/projects?summary=true", async () => {
    const initial = makeProject("proj-1", "Hydrated Tower");
    const summaries = [
      { id: "proj-1", name: "Hydrated Tower", client: "C1", clientName: "C1", isTrial: false, isOwner: true },
      { id: "proj-2", name: "Project Two", client: "C2", clientName: "C2", isTrial: false, isOwner: true },
    ];

    fetchMock.mockImplementation(async (url: string) => {
      if (url === "/api/projects?summary=true") {
        return {
          ok: true,
          json: async () => ({
            projects: [
              ...summaries,
              { id: "proj-3", name: "Project Three", client: "C3", clientName: "C3", isTrial: false, isOwner: true },
            ],
          }),
        };
      }
      return { ok: true, json: async () => makeProject("proj-2", "Project Two") };
    });

    function SummaryProbe() {
      const { projects, projectsLoading, refreshProjects } = useProject();
      return (
        <div>
          <span data-testid="summaries-count">{projects.length}</span>
          <span data-testid="summaries-loading">{String(projectsLoading)}</span>
          <span data-testid="summaries-names">{projects.map((p) => p.name).join(",")}</span>
          <button type="button" onClick={() => void refreshProjects()}>
            Refresh Summaries
          </button>
        </div>
      );
    }

    render(
      <ProjectProvider initialProject={initial} initialProjects={summaries}>
        <SummaryProbe />
      </ProjectProvider>
    );

    expect(screen.getByTestId("summaries-count").textContent).toBe("2");
    expect(screen.getByTestId("summaries-loading").textContent).toBe("false");
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText("Refresh Summaries"));

    await waitFor(() => {
      expect(screen.getByTestId("summaries-count").textContent).toBe("3");
    });
    expect(fetchMock).toHaveBeenCalledWith("/api/projects?summary=true");
  });

  it("caches fetched projects in memory across switches, supports prefetchProject, mutateProject cache sync, and force refreshProject", async () => {
    const initial = makeProject("proj-1", "Tower One");
    const proj2 = makeProject("proj-2", "Tower Two");
    const proj3 = makeProject("proj-3", "Tower Three");

    fetchMock.mockImplementation(async (url: string) => {
      if (url === "/api/projects/proj-2") return { ok: true, json: async () => proj2 };
      if (url === "/api/projects/proj-3") return { ok: true, json: async () => proj3 };
      if (url === "/api/projects/proj-1") return { ok: true, json: async () => ({ ...initial, name: "Tower One Reloaded" }) };
      return { ok: false, status: 404, json: async () => ({}) };
    });

    function CacheProbe() {
      const { selectedProjectId, selectedProject, selectProject, refreshProject, mutateProject, prefetchProject } = useProject();
      return (
        <div>
          <span data-testid="c-id">{selectedProjectId ?? "none"}</span>
          <span data-testid="c-name">{selectedProject?.name ?? "none"}</span>
          <button type="button" onClick={() => selectProject("proj-1")}>Go 1</button>
          <button type="button" onClick={() => selectProject("proj-2")}>Go 2</button>
          <button type="button" onClick={() => selectProject("proj-3")}>Go 3</button>
          <button type="button" onClick={() => void prefetchProject("proj-3")}>Prefetch 3</button>
          <button type="button" onClick={() => mutateProject((p) => (p ? { ...p, name: "Tower One Mutated" } : null))}>Mutate 1</button>
          <button type="button" onClick={() => void refreshProject()}>Force Refresh</button>
        </div>
      );
    }

    render(
      <ProjectProvider initialProject={initial}>
        <CacheProbe />
      </ProjectProvider>
    );

    // Mutate proj-1 in cache, switch to proj-2 (1st fetch), then switch back to proj-1 (cache hit, 0 fetches)
    fireEvent.click(screen.getByText("Mutate 1"));
    expect(screen.getByTestId("c-name").textContent).toBe("Tower One Mutated");

    fireEvent.click(screen.getByText("Go 2"));
    await waitFor(() => expect(screen.getByTestId("c-name").textContent).toBe("Tower Two"));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText("Go 1"));
    await waitFor(() => expect(screen.getByTestId("c-name").textContent).toBe("Tower One Mutated"));
    // Still only 1 fetch (proj-1 came from cache with mutated name)
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Prefetch proj-3 silently without switching active project
    fireEvent.click(screen.getByText("Prefetch 3"));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/projects/proj-3"));
    expect(screen.getByTestId("c-id").textContent).toBe("proj-1");

    // Switching to prefetched proj-3 serves instantly with 0 new fetches
    fireEvent.click(screen.getByText("Go 3"));
    expect(screen.getByTestId("c-name").textContent).toBe("Tower Three");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Force refresh on proj-1 bypasses cache
    fireEvent.click(screen.getByText("Go 1"));
    fireEvent.click(screen.getByText("Force Refresh"));
    await waitFor(() => expect(screen.getByTestId("c-name").textContent).toBe("Tower One Reloaded"));
    expect(fetchMock).toHaveBeenCalledWith("/api/projects/proj-1");
  });
});
