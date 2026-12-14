import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

const { mockDb, mockVerifyProjectAccess, mockGetEffectiveCountrySettings } = vi.hoisted(() => ({
  mockDb: {
    project: {
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  },
  mockVerifyProjectAccess: vi.fn(),
  mockGetEffectiveCountrySettings: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  db: mockDb,
}));

vi.mock("@/lib/project-auth", () => ({
  verifyProjectAccess: mockVerifyProjectAccess,
}));

vi.mock("@/lib/country-overrides", () => ({
  getEffectiveCountrySettings: mockGetEffectiveCountrySettings,
}));

vi.mock("@/lib/audit-logger", () => ({
  logProjectActivity: vi.fn(),
}));

vi.mock("@/lib/audit-diff", () => ({
  computeProjectDiff: vi.fn(async () => ({
    category: "PROJECT",
    description: "Updated",
    details: {},
  })),
}));

import { GET } from "./route";

describe("GET /api/projects/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetEffectiveCountrySettings.mockResolvedValue({});
  });

  it("returns auth response immediately when verifyProjectAccess denies access (401/403/404)", async () => {
    mockVerifyProjectAccess.mockResolvedValueOnce(
      NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    );

    const res = await GET(new Request("http://localhost/api/projects/p-1"), {
      params: Promise.resolve({ id: "p-1" }),
    });
    expect(res.status).toBe(401);
    expect(mockDb.project.findUnique).not.toHaveBeenCalled();
  });

  it("returns 404 when project is missing on detail lookup", async () => {
    mockVerifyProjectAccess.mockResolvedValueOnce({
      user: { id: "u-1", role: "USER" },
      member: { role: "PROJECT_MANAGER", permissions: {} },
      project: { id: "p-missing", userId: "u-1" },
    });
    mockDb.project.findUnique.mockResolvedValueOnce(null);

    const res = await GET(new Request("http://localhost/api/projects/p-missing"), {
      params: Promise.resolve({ id: "p-missing" }),
    });
    expect(res.status).toBe(404);
  });

  it("uses slim includes without duplicating apartmentTemplate/loadLibraryItem inside items or buildingLoads and runs country settings concurrently", async () => {
    let resolveFindUnique!: (val: unknown) => void;
    const findUniquePromise = new Promise((resolve) => {
      resolveFindUnique = resolve;
    });
    mockVerifyProjectAccess.mockResolvedValueOnce({
      user: { id: "u-1", role: "USER" },
      member: { role: "PROJECT_MANAGER", permissions: {} },
      project: { id: "p-1", userId: "u-1" },
    });
    mockDb.project.findUnique.mockReturnValueOnce(findUniquePromise);

    const reqPromise = GET(new Request("http://localhost/api/projects/p-1"), {
      params: Promise.resolve({ id: "p-1" }),
    });

    // Wait a tick for verifyProjectAccess to resolve and both concurrent promises to start
    await vi.waitFor(() => {
      expect(mockDb.project.findUnique).toHaveBeenCalledTimes(1);
      // getEffectiveCountrySettings must have started BEFORE findUnique resolved (parallel Promise.all)
      expect(mockGetEffectiveCountrySettings).toHaveBeenCalledTimes(1);
    });

    resolveFindUnique({
      id: "p-1",
      name: "Slim Project",
      country: "UAE",
      userId: "u-1",
      buildings: [],
      apartmentTemplates: [],
      loadLibraryItems: [],
      members: [],
    });

    const res = await reqPromise;
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.id).toBe("p-1");
    expect(data.isOwner).toBe(true);
    expect(data.countryDefaults).toBeDefined();

    expect(mockDb.project.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "p-1" },
        include: expect.objectContaining({
          buildings: {
            include: {
              floorDesigns: {
                include: {
                  items: true,
                },
              },
              buildingLoads: true,
            },
          },
          apartmentTemplates: {
            include: { rooms: true },
          },
          loadLibraryItems: true,
        }),
      })
    );
  });
});
