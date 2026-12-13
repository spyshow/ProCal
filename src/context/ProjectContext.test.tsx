// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ProjectProvider, useProject } from "./ProjectContext";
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
});
