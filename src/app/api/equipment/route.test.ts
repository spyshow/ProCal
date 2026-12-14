import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockGetSessionUser, mockGetCachedEquipmentCatalog } = vi.hoisted(() => ({
  mockGetSessionUser: vi.fn(),
  mockGetCachedEquipmentCatalog: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getSessionUser: mockGetSessionUser,
}));

vi.mock("@/lib/catalog-cache", () => ({
  getCachedEquipmentCatalog: mockGetCachedEquipmentCatalog,
}));

vi.mock("@/lib/db", () => ({
  db: {
    equipmentCatalog: {
      findMany: vi.fn(() => {
        throw new Error("Should use getCachedEquipmentCatalog instead of direct DB query");
      }),
    },
  },
}));

import { GET } from "./route";

describe("GET /api/equipment", () => {
  const sampleCatalog = [
    {
      id: "eq-1",
      category: "ACB",
      manufacturer: "ABB",
      model: "E2.2B 1600",
      ratedCurrent: 1600,
      family: { id: "fam-1", name: "Emax 2" },
    },
    {
      id: "eq-2",
      category: "MCCB",
      manufacturer: "SCHNEIDER",
      model: "NSX250F",
      ratedCurrent: 250,
      family: { id: "fam-2", name: "ComPact NSX" },
    },
    {
      id: "eq-3",
      category: "MCB",
      manufacturer: "SCHNEIDER",
      model: "iC60N 32A",
      ratedCurrent: 32,
      family: { id: "fam-3", name: "Acti9" },
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSessionUser.mockResolvedValue({ id: "u-1", role: "USER" });
    mockGetCachedEquipmentCatalog.mockResolvedValue(sampleCatalog);
  });

  it("uses getCachedEquipmentCatalog, filters in memory, and sets Cache-Control header", async () => {
    const res = await GET(
      new Request("http://localhost/api/equipment?category=MCCB,MCB&manufacturer=Schneider&minCurrent=50")
    );

    expect(res.status).toBe(200);
    expect(mockGetCachedEquipmentCatalog).toHaveBeenCalledTimes(1);
    expect(res.headers.get("Cache-Control")).toBe(
      "private, max-age=300, stale-while-revalidate=600"
    );

    const data = await res.json();
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({
      id: "eq-2",
      familyId: "fam-2",
      familyName: "ComPact NSX",
    });
  });

  it("returns 401 when unauthenticated", async () => {
    mockGetSessionUser.mockResolvedValueOnce(null);
    const res = await GET(new Request("http://localhost/api/equipment"));
    expect(res.status).toBe(401);
  });
});
