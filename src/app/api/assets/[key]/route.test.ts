import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockGetSessionUser, mockGetLogoAsset } = vi.hoisted(() => ({
  mockGetSessionUser: vi.fn(),
  mockGetLogoAsset: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getSessionUser: mockGetSessionUser,
}));

vi.mock("@/lib/app-settings", () => ({
  getLogoAsset: mockGetLogoAsset,
}));

import { GET } from "./route";

describe("GET /api/assets/[key]", () => {
  const sampleBase64 = Buffer.from("fake-png-bytes").toString("base64");

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSessionUser.mockResolvedValue({ id: "u-1", role: "USER" });
    mockGetLogoAsset.mockResolvedValue({
      mime: "image/png",
      data: sampleBase64,
    });
  });

  it("returns ETag and long-lived immutable Cache-Control for content-addressed logo assets", async () => {
    const res = await GET(new Request("http://localhost/api/assets/logo%3Aabc123"), {
      params: Promise.resolve({ key: "logo%3Aabc123" }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, max-age=86400, immutable");
    const etag = res.headers.get("ETag");
    expect(etag).toBeTruthy();

    // Conditional request with matching If-None-Match returns 304 Not Modified
    const cachedRes = await GET(
      new Request("http://localhost/api/assets/logo%3Aabc123", {
        headers: { "If-None-Match": etag! },
      }),
      { params: Promise.resolve({ key: "logo%3Aabc123" }) }
    );

    expect(cachedRes.status).toBe(304);
    expect(cachedRes.headers.get("ETag")).toBe(etag);
  });

  it("returns 404 when asset is missing", async () => {
    mockGetLogoAsset.mockResolvedValueOnce(null);
    const res = await GET(new Request("http://localhost/api/assets/missing"), {
      params: Promise.resolve({ key: "missing" }),
    });
    expect(res.status).toBe(404);
  });
});
