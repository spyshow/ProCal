import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockGetSessionUser, mockFindMany } = vi.hoisted(() => ({
  mockGetSessionUser: vi.fn(),
  mockFindMany: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getSessionUser: mockGetSessionUser,
}));

vi.mock("@/lib/db", () => ({
  db: {
    breakerFamily: {
      findMany: mockFindMany,
    },
  },
}));

import { GET } from "./route";

describe("GET /api/breaker-families", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSessionUser.mockResolvedValue({ id: "u-1", role: "USER" });
    mockFindMany.mockResolvedValue([
      { id: "fam-1", manufacturer: "SCHNEIDER", category: "ACB", name: "MasterPact MTZ" },
    ]);
  });

  it("returns families with private SWR Cache-Control header", async () => {
    const res = await GET(new Request("http://localhost/api/breaker-families?category=ACB"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe(
      "private, max-age=300, stale-while-revalidate=600"
    );
    const data = await res.json();
    expect(data).toHaveLength(1);
    expect(data[0].id).toBe("fam-1");
  });
});
