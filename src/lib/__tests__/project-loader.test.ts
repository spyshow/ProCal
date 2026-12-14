import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockDb, mockGetEffectiveCountrySettings } = vi.hoisted(() => ({
  mockDb: {
    project: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
    },
  },
  mockGetEffectiveCountrySettings: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  db: mockDb,
}));

vi.mock("@/lib/country-overrides", () => ({
  getEffectiveCountrySettings: mockGetEffectiveCountrySettings,
}));

import { getInitialProjectForUser, getProjectSummariesForUser } from "../project-loader";

describe("getInitialProjectForUser", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetEffectiveCountrySettings.mockResolvedValue({});
  });

  it("returns null if user is null or projectId is missing", async () => {
    expect(await getInitialProjectForUser(null, "proj-1")).toBeNull();
    expect(
      await getInitialProjectForUser({ id: "u-1", role: "USER" }, "")
    ).toBeNull();
    expect(
      await getInitialProjectForUser({ id: "u-1", role: "USER" }, null)
    ).toBeNull();
    expect(mockDb.project.findUnique).not.toHaveBeenCalled();
  });

  it("returns null if user is not ADMIN, owner, or member of the project", async () => {
    mockDb.project.findUnique.mockResolvedValueOnce({
      id: "proj-1",
      name: "Secret Tower",
      country: "UAE",
      userId: "other-owner",
      createdAt: new Date("2026-01-01T00:00:00Z"),
      updatedAt: new Date("2026-01-02T00:00:00Z"),
      buildings: [],
      apartmentTemplates: [],
      loadLibraryItems: [],
      members: [{ id: "m-1", userId: "someone-else", role: "ENGINEER", permissions: null }],
    });

    const res = await getInitialProjectForUser({ id: "u-1", role: "USER" }, "proj-1");
    expect(res).toBeNull();
  });

  it("returns serialized project with role, permissions, countryDefaults, and isOwner for authorized member", async () => {
    mockDb.project.findUnique.mockResolvedValueOnce({
      id: "proj-1",
      name: "Tower Alpha",
      country: "UAE",
      userId: "owner-1",
      createdAt: new Date("2026-01-01T00:00:00Z"),
      updatedAt: new Date("2026-01-02T00:00:00Z"),
      buildings: [],
      apartmentTemplates: [],
      loadLibraryItems: [],
      members: [
        {
          id: "m-1",
          userId: "u-1",
          role: "ENGINEER",
          permissions: { calculator: "EDIT" },
          user: { id: "u-1", name: "Eng", email: "eng@test.com", username: "eng" },
        },
      ],
    });

    const res = await getInitialProjectForUser({ id: "u-1", role: "USER" }, "proj-1");
    expect(res).not.toBeNull();
    expect(res?.id).toBe("proj-1");
    expect(res?.currentMemberRole).toBe("ENGINEER");
    expect(res?.currentMemberPermissions).toMatchObject({ calculator: "EDIT" });
    expect(res?.isOwner).toBe(false);
    expect(res?.countryDefaults).toBeDefined();
    expect(typeof (res as unknown as { createdAt?: unknown })?.createdAt).toBe("string");
  });

  it("allows ADMIN user even when not listed in members", async () => {
    mockDb.project.findUnique.mockResolvedValueOnce({
      id: "proj-2",
      name: "Admin Inspected",
      country: "Germany",
      userId: "owner-2",
      createdAt: new Date("2026-01-01T00:00:00Z"),
      updatedAt: new Date("2026-01-02T00:00:00Z"),
      buildings: [],
      apartmentTemplates: [],
      loadLibraryItems: [],
      members: [],
    });

    const res = await getInitialProjectForUser({ id: "admin-1", role: "ADMIN" }, "proj-2");
    expect(res).not.toBeNull();
    expect(res?.currentMemberRole).toBe("PROJECT_MANAGER");
    expect(res?.isOwner).toBe(false);
  });

  it("avoids duplicating nested apartmentTemplate and loadLibraryItem inside floor items and building loads", async () => {
    mockDb.project.findUnique.mockResolvedValueOnce(null);

    await getInitialProjectForUser({ id: "u-1", role: "USER" }, "proj-slim");

    expect(mockDb.project.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "proj-slim" },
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

describe("getProjectSummariesForUser", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDb.project.findMany.mockResolvedValue([]);
  });

  it("returns empty array without querying DB when user is null", async () => {
    const res = await getProjectSummariesForUser(null);
    expect(res).toEqual([]);
    expect(mockDb.project.findMany).not.toHaveBeenCalled();
  });

  it("queries minimal project summary fields ordered by updatedAt desc and maps clientName/isOwner", async () => {
    mockDb.project.findMany.mockResolvedValueOnce([
      {
        id: "p-1",
        name: "Tower One",
        client: "Client Corp",
        isTrial: false,
        userId: "u-1",
        updatedAt: new Date("2026-12-01T00:00:00Z"),
      },
      {
        id: "p-2",
        name: "Shared Mall",
        client: "",
        isTrial: true,
        userId: "other-user",
        updatedAt: new Date("2026-11-28T00:00:00Z"),
      },
    ]);

    const res = await getProjectSummariesForUser({ id: "u-1", role: "USER" });

    expect(mockDb.project.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          OR: [
            { userId: "u-1" },
            { members: { some: { userId: "u-1" } } },
          ],
        },
        select: {
          id: true,
          name: true,
          client: true,
          isTrial: true,
          userId: true,
        },
        orderBy: { updatedAt: "desc" },
      })
    );
    expect(res).toEqual([
      {
        id: "p-1",
        name: "Tower One",
        client: "Client Corp",
        clientName: "Client Corp",
        isTrial: false,
        isOwner: true,
      },
      {
        id: "p-2",
        name: "Shared Mall",
        client: "",
        clientName: "",
        isTrial: true,
        isOwner: false,
      },
    ]);
  });
});
