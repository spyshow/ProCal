// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  fetchEquipmentCatalog,
  resetEquipmentCatalogCache,
} from "../useEquipmentCatalog";

describe("useEquipmentCatalog client cache & superset filtering", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T10:00:00Z"));
    resetEquipmentCatalogCache();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    resetEquipmentCatalogCache();
  });

  it("deduplicates concurrent fetches, caches for 5 min, and satisfies filtered queries from cached full catalog in memory", async () => {
    const fullCatalog = [
      { id: "1", category: "ACB", manufacturer: "ABB", model: "E2.2", ratedCurrent: 1600 },
      { id: "2", category: "MCCB", manufacturer: "SCHNEIDER", model: "NSX250", ratedCurrent: 250 },
      { id: "3", category: "MCB", manufacturer: "SCHNEIDER", model: "iC60", ratedCurrent: 32 },
      { id: "4", category: "OTHER", manufacturer: "ABB", model: "Aux", ratedCurrent: 10 },
    ];

    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => fullCatalog,
    });

    const [a, b] = await Promise.all([
      fetchEquipmentCatalog(""),
      fetchEquipmentCatalog(""),
    ]);

    expect(a).toHaveLength(4);
    expect(b).toHaveLength(4);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Filtered query within 5 min should derive from cached full catalog without any network call
    const filtered = await fetchEquipmentCatalog("category=ACB,MCCB&manufacturer=SCHNEIDER");
    expect(filtered).toHaveLength(1);
    expect(filtered[0].id).toBe("2");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Still cached at 4 minutes (previous 60s TTL would have expired)
    vi.advanceTimersByTime(4 * 60 * 1000);
    await fetchEquipmentCatalog("");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Expires after 5 minutes
    vi.advanceTimersByTime(61 * 1000);
    await fetchEquipmentCatalog("");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("unifies cache on /api/equipment even when a filtered query runs first, so cross-page switches make only 1 request", async () => {
    const fullCatalog = [
      { id: "1", category: "ACB", manufacturer: "ABB", model: "E2.2", ratedCurrent: 1600 },
      { id: "2", category: "MCCB", manufacturer: "SCHNEIDER", model: "NSX250", ratedCurrent: 250 },
      { id: "3", category: "MCB", manufacturer: "SCHNEIDER", model: "iC60", ratedCurrent: 32 },
      { id: "4", category: "OTHER", manufacturer: "ABB", model: "Aux", ratedCurrent: 10 },
    ];

    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => fullCatalog,
    });

    // Step 1: /breaker-schedule requests filtered categories first
    const breakers = await fetchEquipmentCatalog("category=ACB,MCCB,MCB");
    expect(breakers).toHaveLength(3);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/equipment");

    // Step 2: /riser or /reports requests by manufacturer — zero extra network calls
    const schneider = await fetchEquipmentCatalog("manufacturer=SCHNEIDER");
    expect(schneider.map((i) => i.id)).toEqual(["2", "3"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Step 3: Full catalog request — still zero extra network calls
    const all = await fetchEquipmentCatalog("");
    expect(all).toHaveLength(4);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
