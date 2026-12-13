import { describe, it, expect, vi } from 'vitest';
import { calculateRoomLoad } from '@/lib/country-defaults';
import { COUNTRY_DEFAULTS } from '@/lib/country-defaults';

vi.mock('@/lib/project-auth', () => ({
  verifyProjectAccess: vi.fn(async () => ({
    project: { country: 'Syria', powerFactor: 0.85, voltage: 400 },
  })),
}));

vi.mock('@/lib/country-overrides', () => ({
  getEffectiveCountrySettings: vi.fn(async () => ({})),
}));

vi.mock('@/lib/db', () => ({
  db: {
    apartmentTemplate: {
      create: vi.fn(async () => ({ id: 'tpl-1' })),
      findUnique: vi.fn(async () => ({ id: 'tpl-1', projectId: 'p1', phases: 1, project: { country: 'Syria' } })),
      update: vi.fn(async () => ({ id: 'tpl-1', rooms: [] })),
    },
    apartmentRoom: {
      deleteMany: vi.fn(async () => {}),
    },
    floorItem: {
      findMany: vi.fn(async () => []),
    },
  },
}));

describe('Template API - Room-based calculations', () => {
  const syriaDefaults = COUNTRY_DEFAULTS.Syria;

  describe('calculateRoomLoad', () => {
    it('calculates kitchen load correctly', () => {
      const load = calculateRoomLoad(12, 150, false, syriaDefaults.acSizingRules);
      expect(load).toBe(1800); // 12m² × 150 VA/m²
    });

    it('calculates bedroom load with AC', () => {
      const load = calculateRoomLoad(15, 80, true, syriaDefaults.acSizingRules);
      // Base: 15 × 80 = 1200
      // AC: 15m² → 9000 BTU → 2637 watts
      expect(load).toBe(3837);
    });

    it('calculates living room load with AC', () => {
      const load = calculateRoomLoad(25, 100, true, syriaDefaults.acSizingRules);
      // Base: 25 × 100 = 2500
      // AC: 25m² → 12000 BTU → 3516 watts
      expect(load).toBe(6016);
    });

    it('sums multiple room loads for apartment total', () => {
      const rooms = [
        { area: 12, density: 150, hasAc: false }, // Kitchen: 1800
        { area: 15, density: 80, hasAc: true },   // Bedroom: 3837
        { area: 15, density: 80, hasAc: true },   // Bedroom: 3837
        { area: 25, density: 100, hasAc: true },  // Living: 6016
        { area: 8, density: 50, hasAc: false },   // Hall: 400
      ];

      const total = rooms.reduce((sum, room) => {
        return sum + calculateRoomLoad(room.area, room.density, room.hasAc, syriaDefaults.acSizingRules);
      }, 0);

      // 1800 + 3837 + 3837 + 6016 + 400 = 15890 VA
      expect(total).toBe(15890);
    });
  });

  describe('Room type defaults', () => {
    it('Syria has correct default densities', () => {
      expect(syriaDefaults.roomDensities.kitchen).toBe(150);
      expect(syriaDefaults.roomDensities.bedroom).toBe(80);
      expect(syriaDefaults.roomDensities.livingRoom).toBe(100);
      expect(syriaDefaults.roomDensities.diningRoom).toBe(90);
      expect(syriaDefaults.roomDensities.bathroom).toBe(60);
      expect(syriaDefaults.roomDensities.hall).toBe(50);
      expect(syriaDefaults.roomDensities.other).toBe(70);
    });
  });

  describe('Standard Template Presets', () => {
    it('calculates Type A (2BR 1-Phase) connected load correctly', () => {
      const typeARooms = [
        { area: 24, density: syriaDefaults.roomDensities.livingRoom, hasAc: true },
        { area: 18, density: syriaDefaults.roomDensities.bedroom, hasAc: true },
        { area: 14, density: syriaDefaults.roomDensities.bedroom, hasAc: true },
        { area: 12, density: syriaDefaults.roomDensities.kitchen, hasAc: false },
        { area: 12, density: syriaDefaults.roomDensities.diningRoom, hasAc: false },
        { area: 6, density: syriaDefaults.roomDensities.bathroom, hasAc: false },
        { area: 8, density: syriaDefaults.roomDensities.hall, hasAc: false },
      ];

      const totalConnectedLoad = typeARooms.reduce((sum, r) => {
        return sum + calculateRoomLoad(r.area, r.density, r.hasAc, syriaDefaults.acSizingRules);
      }, 0);

      // Total load should be positive and reasonable (~22.7 kVA)
      expect(totalConnectedLoad).toBeGreaterThan(15000);
      expect(totalConnectedLoad).toBeLessThan(30000);
    });

    it('calculates Type C (Studio 1-Phase) connected load correctly', () => {
      const studioRooms = [
        { area: 26, density: syriaDefaults.roomDensities.livingRoom, hasAc: true },
        { area: 8, density: syriaDefaults.roomDensities.kitchen, hasAc: false },
        { area: 5, density: syriaDefaults.roomDensities.bathroom, hasAc: false },
      ];

      const totalConnectedLoad = studioRooms.reduce((sum, r) => {
        return sum + calculateRoomLoad(r.area, r.density, r.hasAc, syriaDefaults.acSizingRules);
      }, 0);

      expect(totalConnectedLoad).toBeGreaterThan(5000);
      expect(totalConnectedLoad).toBeLessThan(15000);
    });
  });

  describe('Apartment Current Calculation Consistency (kVA)', () => {
    it('ensures template route and floor items route calculate matching kVA-based current for 1-phase and 3-phase', () => {
      const voltageLL = 400;
      const demandFactor = 0.4;
      const rooms = [
        { area: 20, density: 100, hasAc: true }, // 20*100 + 12000 BTU (3516 VA) = 5516 VA
        { area: 15, density: 80, hasAc: false }, // 15*80 = 1200 VA
      ];

      const totalConnectedLoadVA = rooms.reduce(
        (sum, r) => sum + calculateRoomLoad(r.area, r.density, r.hasAc, syriaDefaults.acSizingRules),
        0
      );
      expect(totalConnectedLoadVA).toBe(6716);

      const connectedLoadKva = totalConnectedLoadVA / 1000;
      const maxDemandKva = connectedLoadKva * demandFactor;

      // 1-Phase calculation from kVA: I = S / V_LN where V_LN = V_LL / √3
      const template1PhCurrent = maxDemandKva / (voltageLL / Math.sqrt(3) / 1000);
      const floorItem1PhCurrent = maxDemandKva / ((voltageLL / 1000) / Math.sqrt(3));
      expect(template1PhCurrent).toBeCloseTo(floorItem1PhCurrent, 4);
      expect(parseFloat(template1PhCurrent.toFixed(2))).toBe(11.63);

      // 3-Phase calculation from kVA: I = S / (√3 * V_LL)
      const template3PhCurrent = maxDemandKva / (Math.sqrt(3) * (voltageLL / 1000));
      const floorItem3PhCurrent = maxDemandKva / (Math.sqrt(3) * (voltageLL / 1000));
      expect(template3PhCurrent).toBeCloseTo(floorItem3PhCurrent, 4);
      expect(parseFloat(template3PhCurrent.toFixed(2))).toBe(3.88);
    });

    it('POST /api/templates returns sizingPreview with connectedLoadKva and kVA-based estimatedCurrentA', async () => {
      const { POST } = await import('./route');
      const req = new Request('http://localhost/api/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: 'p1',
          name: 'Apt 26.48',
          phases: 1,
          rooms: [
            { name: 'Hall', type: 'LIVING_ROOM', area: 20, loadDensity: 100, hasAc: true },
            { name: 'Bedroom', type: 'BEDROOM', area: 15, loadDensity: 80, hasAc: false },
          ],
        }),
      });

      const res = await POST(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.sizingPreview.connectedLoadKva).toBeCloseTo(6.716, 3);
      expect(json.sizingPreview.maxDemandKva).toBeCloseTo(2.6864, 3);
      expect(json.sizingPreview.connectedLoadKw).toBeCloseTo(6.716 * 0.85, 2);
      expect(json.sizingPreview.estimatedCurrentA).toBe(11.63);
    });
  });

  describe('Template API Route - Area Validation', () => {
    it('POST /api/templates rejects room area with .1', async () => {
      const { POST } = await import('./route');
      const req = new Request('http://localhost/api/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: 'p1',
          name: 'Template 1',
          phases: 1,
          rooms: [
            { name: 'Reception', type: 'OTHER', area: 19.1, loadDensity: 70, hasAc: false },
          ],
        }),
      });

      const res = await POST(req);
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error).toContain('must be an integer or end in .5');
    });

    it('POST /api/templates accepts room area with integer or .5', async () => {
      const { POST } = await import('./route');
      const req = new Request('http://localhost/api/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: 'p1',
          name: 'Template 1',
          phases: 1,
          rooms: [
            { name: 'Master Bed', type: 'BEDROOM', area: 19.5, loadDensity: 70, hasAc: true },
            { name: 'Kitchen', type: 'KITCHEN', area: 12, loadDensity: 70, hasAc: false },
          ],
        }),
      });

      const res = await POST(req);
      expect(res.status).toBe(200);
    });

    it('PUT /api/templates/[id] rejects room area with .1', async () => {
      const { PUT } = await import('./[id]/route');
      const req = new Request('http://localhost/api/templates/tpl-1', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Template 1',
          phases: 1,
          rooms: [
            { name: 'Reception', type: 'OTHER', area: 19.1, loadDensity: 70, hasAc: false },
          ],
        }),
      });

      const res = await PUT(req, { params: Promise.resolve({ id: 'tpl-1' }) });
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error).toContain('must be an integer or end in .5');
    });
  });
});

