// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  fetchBreakerSettings,
  invalidateBreakerSettingsCache,
  fetchBreakerFamilies,
  resetBreakerDataCaches,
} from "../useBreakerData";

describe("useBreakerData shared client cache", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T10:00:00Z"));
    resetBreakerDataCaches();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    resetBreakerDataCaches();
  });

  it("deduplicates concurrent fetchBreakerSettings calls without ?t= cache busting and invalidates on mutation", async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [{ id: "bs-1", breakerId: "b-1", ir: 400 }],
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [{ id: "bs-1", breakerId: "b-1", ir: 500 }],
      });

    const [r1, r2, r3] = await Promise.all([
      fetchBreakerSettings(),
      fetchBreakerSettings(),
      fetchBreakerSettings(),
    ]);

    expect(r1).toHaveLength(1);
    expect(r2).toHaveLength(1);
    expect(r3).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/breaker-settings");

    // Subsequent call within TTL uses cache
    await fetchBreakerSettings();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Invalidate after mutation triggers a fresh fetch
    invalidateBreakerSettingsCache();
    const updated = await fetchBreakerSettings();
    expect(updated[0].ir).toBe(500);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("caches and deduplicates fetchBreakerFamilies for 5 minutes", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => [{ id: "fam-1", manufacturer: "ABB", category: "ACB", name: "Emax 2" }],
    });

    const [f1, f2] = await Promise.all([
      fetchBreakerFamilies(),
      fetchBreakerFamilies(),
    ]);
    expect(f1).toHaveLength(1);
    expect(f2).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/breaker-families");

    vi.advanceTimersByTime(4 * 60 * 1000);
    await fetchBreakerFamilies();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(61 * 1000);
    await fetchBreakerFamilies();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
