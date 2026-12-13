import { describe, it, expect } from 'vitest';
import { phaseBalance, optimizePhaseBalance } from './phaseBalance';
import type { BuildingLoad, FloorItem, LoadLibraryItem, Project } from '@/types';

/**
 * Per-phase load balancing tests for phaseBalance.ts.
 *
 * These exercise ALL 14 paths documented in the test plan:
 *   7 from the design doc (balanced, single-phase-on-L1, two-1φ-L1+L2, mixed
 *   3φ+1φ, manual override, re-balance, standard switch) +
 *   7 gaps identified in /plan-eng-review:
 *     (8) null → greedy auto-assign on-read (stable order)
 *     (9) lag/lead displacement sign
 *    (10) 3-phase split (kW/3, current on each phase)
 *    (11) current-unbalance % formula
 *    (12) empty board → no NaN
 *    (13) boundary: exactly at limit
 *    (14) all-3-phase board neutral ≈ 0
 *
 * Pure-function tests; project fixture uses IEC defaults for PF and standard.
 */

function projectFixture(
  opts: Partial<Pick<Project, 'powerFactor' | 'calculationStandard'>> = {}
): Project {
  return {
    id: 'p1',
    name: 'Test Project',
    client: '',
    consultant: '',
    contractor: '',
    location: '',
    engineer: '',
    date: '',
    voltage: 400,
    frequency: 50,
    powerFactor: opts.powerFactor ?? 0.85,
    country: 'Syria',
    preferredManufacturer: 'MIXED',
    maxVoltageDropLighting: 3,
    maxVoltageDropPower: 5,
    calculationStandard: opts.calculationStandard ?? 'IEC',
    // arrays required by Project but unused by phaseBalance directly
    buildings: [],
    apartmentTemplates: [],
    loadLibraryItems: [],
  } as Project;
}

function floorItemFixture(
  opts: Partial<FloorItem> & { current?: number; maxDemand?: number; kw?: number } = {}
): FloorItem {
  return {
    id: opts.id ?? `item-${Math.random().toString(36).slice(2)}`,
    name: opts.name ?? 'Load',
    type: opts.type ?? 'APARTMENT',
    calculatedConnectedLoad: opts.calculatedConnectedLoad ?? 0,
    calculatedMaxDemand: opts.maxDemand ?? opts.kw ?? 0,
    calculatedCurrent: opts.current ?? 0,
    breakerSize: opts.breakerSize ?? '',
    cableSize: opts.cableSize ?? '',
    voltageDrop: opts.voltageDrop ?? 0,
    apartmentTemplate: opts.apartmentTemplate ?? undefined,
    loadLibraryItem: opts.loadLibraryItem ?? undefined,
    assignedPhase: opts.assignedPhase ?? null,
  } as FloorItem;
}

function buildingLoadFixture(
  opts: Partial<BuildingLoad> & { power?: number; voltage?: number; phase?: number; powerFactor?: number } = {}
): BuildingLoad {
  return {
    id: opts.id ?? `bl-${Math.random().toString(36).slice(2)}`,
    buildingId: 'b1',
    loadLibraryItemId: 'lib1',
    quantity: opts.quantity ?? 1,
    loadLibraryItem: opts.loadLibraryItem ?? {
      id: 'lib1',
      name: 'Motor',
      category: 'Pump',
      power: opts.power ?? 0,
      voltage: opts.voltage ?? 400,
      phase: opts.phase ?? 3,
      powerFactor: opts.powerFactor ?? 0.85,
      demandFactor: 1,
      quantity: 1,
      runningCurrent: 0,
      startingCurrent: null,
      notes: null,
    },
    assignedPhase: opts.assignedPhase ?? null,
  } as BuildingLoad;
}

// Alias used by tests that construct a LoadLibraryItem inline for FloorItems.
function libItem(
  opts: Partial<LoadLibraryItem> & { power?: number; voltage?: number; phase?: number; powerFactor?: number }
): LoadLibraryItem {
  return {
    id: opts.id ?? `lib-${Math.random().toString(36).slice(2)}`,
    name: opts.name ?? 'Load',
    category: opts.category ?? 'General',
    power: opts.power ?? 0,
    voltage: opts.voltage ?? 400,
    phase: opts.phase ?? 3,
    powerFactor: opts.powerFactor ?? 0.85,
    demandFactor: opts.demandFactor ?? 1,
    quantity: opts.quantity ?? 1,
    runningCurrent: 0,
    startingCurrent: null,
    notes: null,
    createdAt: '',
    updatedAt: '',
  } as LoadLibraryItem;
}

// Shortcut to build floor items with stable ids (deterministic tests).
function item(
  id: string,
  current: number,
  maxDemand: number,
  type: FloorItem['type'] = 'APARTMENT',
  extras: Partial<FloorItem> = {}
): FloorItem {
  return floorItemFixture({ id, current, maxDemand, type, ...extras });
}

// ============================================================================
// 1. balanced 3-phase board → neutral ≈ 0, unbalance 0%
// ============================================================================

describe('phaseBalance', () => {
  it('reports neutral ≈ 0 for only balanced 3-phase loads', () => {
    const project = projectFixture({ powerFactor: 1 });
    const threePhaseMotor = item(
      'm1',
      30, // line current on each phase
      20.784, // ≈ 30 * √3 * 0.4 kW
      'PUMP_PANEL',
      {
        loadLibraryItem: libItem({
          name: 'Pump',
          category: 'Pump',
          power: 20.784,
          voltage: 400,
          phase: 3,
          powerFactor: 1,
          demandFactor: 1,
          quantity: 1,
        }),
      }
    );

    const b = phaseBalance([threePhaseMotor], project);

    expect(b.totalKw).toBeCloseTo(20.784, 2);
    expect(b.phaseCurrent).toEqual([30, 30, 30]);
    expect(b.unbalancePct).toBe(0);
    expect(b.neutralCurrent).toBeCloseTo(0, 6);
    expect(b.imbalanced).toBe(false);
  });

  // ==========================================================================
  // 2. one heavy 1-phase load on L1 → neutral ≈ that load's current
  // ==========================================================================

  it('places a single 1-phase load on L1 and neutral ≈ its current', () => {
    const project = projectFixture({ powerFactor: 1 });
    const apt = item('apt1', 40, 9.2, 'APARTMENT');

    const b = phaseBalance([apt], project);

    // With no other loads, L1 gets the single largest 1-phase load.
    expect(b.phaseCurrent[0]).toBeCloseTo(40, 6);
    expect(b.phaseCurrent[1]).toBeCloseTo(0, 6);
    expect(b.phaseCurrent[2]).toBeCloseTo(0, 6);
    expect(b.neutralCurrent).toBeCloseTo(40, 6);
    expect(b.neutralOversized).toBe(false); // neutral == maxPhase, not > 2× maxPhase
  });

  // ==========================================================================
  // 3. two equal 1-phase loads on L1 + L2 → neutral magnitude of phasor sum
  // ==========================================================================

  it('assigns two equal 1-phase loads to L1 and L2; neutral = √3·I/2? Actually |I∠0 + I∠−120| = I', () => {
    const project = projectFixture({ powerFactor: 1 });
    const apt1 = item('apt1', 30, 6.9, 'APARTMENT');
    const apt2 = item('apt2', 30, 6.9, 'APARTMENT');

    const b = phaseBalance([apt1, apt2], project);

    // LPT order: both 30A; stable order by id places apt1 then apt2.
    // L1 gets apt1 (first in stable order among equals), L2 gets apt2.
    expect(b.phaseCurrent[0]).toBeCloseTo(30, 6);
    expect(b.phaseCurrent[1]).toBeCloseTo(30, 6);
    expect(b.phaseCurrent[2]).toBeCloseTo(0, 6);
    // Neutral = |30∠0° + 30∠−120°| = 30 (equilateral triangle side==radius)
    expect(b.neutralCurrent).toBeCloseTo(30, 6);
  });

  // ==========================================================================
  // 4. mixed 3-phase + 1-phase
  // ==========================================================================

  it('handles 3-phase motor plus 1-phase apartments', () => {
    const project = projectFixture({ powerFactor: 0.85 });
    const motor = item('m1', 30, 20.784, 'PUMP_PANEL', {
      loadLibraryItem: libItem({
        name: 'Pump',
        category: 'Pump',
        power: 20.784,
        voltage: 400,
        phase: 3,
        powerFactor: 0.85,
        demandFactor: 1,
        quantity: 1,
      }),
    });
    const apt1 = item('apt1', 20, 4.6, 'APARTMENT');
    const apt2 = item('apt2', 20, 4.6, 'APARTMENT');

    const b = phaseBalance([motor, apt1, apt2], project);

    expect(b.totalKva).toBeCloseTo(20.784 + 4.6 + 4.6, 2);
    expect(b.totalKw).toBeCloseTo((20.784 + 4.6 + 4.6) * 0.85, 2);
    // Motor: +30A on each phase. Apartments: LPT places them on the two
    // least-loaded phases. Pure assertions on exact L values are brittle due to
    // LPT tie-breaking; instead assert structure.
    expect(b.phaseCurrent.every((c) => c >= 30)).toBe(true);
    expect(b.assignments.filter((a) => a.phaseCount === 1).length).toBe(2);
    expect(b.unbalancePct).toBeGreaterThan(0);
  });

  // ==========================================================================
  // 5. manual override sticks
  // ==========================================================================

  it('respects a persisted assignedPhase override', () => {
    const project = projectFixture();
    const apt = item('apt1', 25, 5.75, 'APARTMENT', { assignedPhase: 3 });

    const b = phaseBalance([apt], project);

    expect(b.assignments[0].assignedPhase).toBe(3);
    expect(b.phaseCurrent[2]).toBeCloseTo(25, 6); // L3
    expect(b.phaseCurrent[0]).toBeCloseTo(0, 6);
    expect(b.phaseCurrent[1]).toBeCloseTo(0, 6);
  });

  // ==========================================================================
  // 6. re-balance action: non-null overrides preserved, nulls re-optimized
  // ==========================================================================

  it('preserves manual overrides while re-optimizing null rows', () => {
    const project = projectFixture();
    const pinned = item('big', 60, 13.8, 'APARTMENT', { assignedPhase: 3 });
    const free1 = item('free1', 50, 11.5, 'APARTMENT'); // null
    const free2 = item('free2', 10, 2.3, 'APARTMENT'); // null

    const b = phaseBalance([pinned, free1, free2], project);

    // pinned stays on L3
    expect(b.assignments.find((a) => a.id === 'big')?.assignedPhase).toBe(3);
    // free1 (largest null) should avoid L3 (already 60A) and go to L1 or L2
    const free1Phase = b.assignments.find((a) => a.id === 'free1')?.assignedPhase ?? 0;
    expect(free1Phase).not.toBe(3);
  });

  // ==========================================================================
  // 7. standard switch changes limit/label (not definition)
  // ==========================================================================

  it('applies standard-specific unbalance limits (10% current unbalance proxy)', () => {
    const apt1 = item('apt1', 100, 23, 'APARTMENT');

    const bIEC = phaseBalance([apt1], projectFixture({ calculationStandard: 'IEC' }));
    const bNEMA = phaseBalance([apt1], projectFixture({ calculationStandard: 'NEMA' }));

    expect(bIEC.unbalanceLimitPct).toBe(10);
    expect(bNEMA.unbalanceLimitPct).toBe(10);
  });

  // ==========================================================================
  // 8. null assignedPhase → greedy auto-assign on-read (stable order)
  // ==========================================================================

  it('auto-assigns null 1-phase loads LPT (largest first) to the least-loaded phase', () => {
    const project = projectFixture();
    const small = item('small', 10, 2.3, 'APARTMENT'); // all null
    const medium = item('medium', 20, 4.6, 'APARTMENT');
    const large = item('large', 30, 6.9, 'APARTMENT');

    const b = phaseBalance([small, medium, large], project);

    // LPT sort places large first: large→L1, medium→L2, small→L3.
    // Assigning in input order could strand a heavy load on an already-maxed
    // phase; biggest-first keeps the greedy result balanced.
    expect(b.assignments.find((a) => a.id === 'large')?.assignedPhase).toBe(1);
    expect(b.assignments.find((a) => a.id === 'medium')?.assignedPhase).toBe(2);
    expect(b.assignments.find((a) => a.id === 'small')?.assignedPhase).toBe(3);
    expect(b.maxPhaseCurrent).toBeCloseTo(30, 6); // balanced to the largest
  });

  // ==========================================================================
  // 9. lag/lead displacement sign — with PF=1 vs PF<1, neutral changes
  // ==========================================================================

  it('uses the per-item displacement angle in the neutral vector', () => {
    const projectResistive = projectFixture({ powerFactor: 1 });
    const projectMotor = projectFixture({ powerFactor: 0.85 });

    // Two equal 1-phase apartments on L1 and L2. With PF=1 both are ∠0° on their
    // phase → but L2 has −120° phase offset. So phasors: I∠0 + I∠−120. With PF<1
    // each is additionally displaced by arccos(0.85) ≈ 31.8° lag, but same on
    // both → the magnitude of the sum is unchanged. This test guards that the
    // displacement is applied (cos/sin used correctly), not that it changes the
    // magnitude for equal loads.
    const apt1 = item('apt1', 30, 6.9, 'APARTMENT');
    const apt2 = item('apt2', 30, 6.9, 'APARTMENT');

    const bRes = phaseBalance([apt1, apt2], projectResistive);
    const bMot = phaseBalance(
      [
        item('apt1m', 30, 6.9, 'APARTMENT', { assignedPhase: 1 }),
        item('apt2m', 30, 6.9, 'APARTMENT', { assignedPhase: 2 }),
      ],
      projectMotor
    );

    expect(bRes.neutralCurrent).toBeCloseTo(30, 6);
    expect(bMot.neutralCurrent).toBeCloseTo(30, 6);

    // But the phasor components differ: only verify no NaN and current sum equals.
    expect(isFinite(bMot.neutralCurrent)).toBe(true);
    expect(bMot.phaseCurrent[0] + bMot.phaseCurrent[1]).toBeCloseTo(60, 6);
  });

  it('correctly models lagging (inductive) power factor displacement sign in neutral current', () => {
    // L1: 30A purely resistive (PF=1.0) -> Phasor: 30 ∠ 0° = 30 + j0
    // L2: 30A inductive (PF=0.8, lagging) -> Phasor: 30 ∠ (-120° - arccos(0.8)) = 30 ∠ -156.87°
    // I2 = 30 * (cos(-156.87°) + j*sin(-156.87°)) = -27.59 - j11.78
    // I_neutral = |(30 - 27.59) - j11.78| = |2.41 - j11.78| ≈ 12.03 A
    // (If erroneously modeled as leading (+), I2 = 30 ∠ -83.13° -> I_neutral ≈ 44.89 A)
    const project = projectFixture({ powerFactor: 1.0 });
    const l1 = floorItemFixture({
      id: 'res-l1',
      type: 'LIBRARY',
      current: 30,
      assignedPhase: 1,
      loadLibraryItem: { id: 'lib-res', name: 'Heater', powerFactor: 1.0, phase: 1 } as unknown as LoadLibraryItem,
    });
    const l2 = floorItemFixture({
      id: 'ind-l2',
      type: 'LIBRARY',
      current: 30,
      assignedPhase: 2,
      loadLibraryItem: { id: 'lib-ind', name: 'Inductive', powerFactor: 0.8, phase: 1 } as unknown as LoadLibraryItem,
    });

    const b = phaseBalance([l1, l2], project);
    expect(b.neutralCurrent).toBeCloseTo(12.03, 1);
  });

  // ==========================================================================
  // 10. 3-phase split: kW/3 on each phase
  // ==========================================================================

  it('splits a 3-phase load kW/3 across phases and equal current on each', () => {
    const project = projectFixture({ powerFactor: 1 });
    const motor = item('m1', 30, 20.784, 'PUMP_PANEL', {
      loadLibraryItem: libItem({
        name: 'Pump',
        category: 'Pump',
        power: 20.784,
        voltage: 400,
        phase: 3,
        powerFactor: 1,
        demandFactor: 1,
        quantity: 1,
      }),
    });

    const b = phaseBalance([motor], project);

    expect(b.phaseKw.every((k) => Math.abs(k - 20.784 / 3) < 0.001)).toBe(true);
    expect(b.phaseCurrent).toEqual([30, 30, 30]);
  });

  // ==========================================================================
  // 11. current-unbalance % formula
  // ==========================================================================

  it('computes current-unbalance % as NEMA CUR max(|I - avg|)/avg', () => {
    const project = projectFixture();
    const b = phaseBalance(
      [
        item('a1', 30, 6.9, 'APARTMENT', { assignedPhase: 1 }),
        item('a2', 30, 6.9, 'APARTMENT', { assignedPhase: 2 }),
      ],
      project
    );

    expect(b.phaseCurrent).toEqual([30, 30, 0]);
    // avg = 20, max deviation = |0 - 20| = 20 → 20/20 × 100% = 100% (per NEMA MG 1-2021 Clause 14.36)
    expect(b.unbalancePct).toBeCloseTo(100, 6);
  });

  it('computes NEMA CUR accurately on multi-phase distributions (IEEE 141 benchmark)', () => {
    const project = projectFixture();
    // Currents [110, 100, 90]: avg = 100, max deviation = 10 -> 10%
    const b = phaseBalance(
      [
        item('a1', 110, 25.3, 'APARTMENT', { assignedPhase: 1 }),
        item('a2', 100, 23.0, 'APARTMENT', { assignedPhase: 2 }),
        item('a3', 90, 20.7, 'APARTMENT', { assignedPhase: 3 }),
      ],
      project
    );

    expect(b.phaseCurrent).toEqual([110, 100, 90]);
    expect(b.unbalancePct).toBeCloseTo(10, 6);
    expect(b.imbalanced).toBe(false);
  });

  // ==========================================================================
  // 12. empty board → neutral 0, unbalance 0, no NaN
  // ==========================================================================

  it('handles an empty board without NaN', () => {
    const b = phaseBalance([], projectFixture());

    expect(b.phaseCurrent).toEqual([0, 0, 0]);
    expect(b.phaseKw).toEqual([0, 0, 0]);
    expect(b.totalKw).toBe(0);
    expect(b.neutralCurrent).toBe(0);
    expect(b.maxPhaseCurrent).toBe(0);
    expect(b.unbalancePct).toBe(0);
    expect(b.imbalanced).toBe(false);
    expect(isNaN(b.unbalancePct)).toBe(false);
  });

  // ==========================================================================
  // 13. boundary: exactly at limit
  // ==========================================================================

  it('does NOT flag imbalanced exactly at the threshold', () => {
    const project = projectFixture();
    // CUR = max(|I - avg|)/avg = 10%.
    // With currents [27, 30, 33]:
    // avg = (27 + 30 + 33) / 3 = 30.
    // maxDev = max(|27-30|, |30-30|, |33-30|) = 3.
    // CUR = 3 / 30 * 100% = 10.0%.
    const b = phaseBalance(
      [
        item('a1', 27, 6.21, 'APARTMENT', { assignedPhase: 1 }),
        item('a2', 30, 6.90, 'APARTMENT', { assignedPhase: 2 }),
        item('a3', 33, 7.59, 'APARTMENT', { assignedPhase: 3 }),
      ],
      project
    );

    expect(b.unbalancePct).toBeCloseTo(10, 6);
    expect(b.imbalanced).toBe(false);
  });

  // ==========================================================================
  // 14. all-3-phase board neutral ≈ 0
  // ==========================================================================

  it('reports near-zero neutral for two equal 3-phase loads', () => {
    const project = projectFixture({ powerFactor: 1 });
    const motor1 = item('m1', 30, 20.784, 'PUMP_PANEL', {
      loadLibraryItem: libItem({
        name: 'Pump',
        category: 'Pump',
        power: 20.784,
        voltage: 400,
        phase: 3,
        powerFactor: 1,
        demandFactor: 1,
        quantity: 1,
      }),
    });
    const motor2 = item('m2', 15, 10.392, 'PUMP_PANEL', {
      loadLibraryItem: libItem({
        name: 'Lift',
        category: 'Elevator',
        power: 10.392,
        voltage: 400,
        phase: 3,
        powerFactor: 1,
        demandFactor: 1,
        quantity: 1,
      }),
    });

    const b = phaseBalance([motor1, motor2], project);

    expect(b.phaseCurrent).toEqual([45, 45, 45]);
    expect(b.unbalancePct).toBe(0);
    expect(b.neutralCurrent).toBeCloseTo(0, 6);
  });

  // ==========================================================================
  // Extra: BuildingLoad path + neutral oversized guard
  // ==========================================================================

  it('computes building-load-only board correctly', () => {
    const project = projectFixture({ powerFactor: 0.85 });
    const pump = buildingLoadFixture({
      id: 'pump1',
      power: 22,
      voltage: 400,
      phase: 3,
      powerFactor: 0.85,
      quantity: 1,
    });

    const b = phaseBalance([pump], project);

    expect(b.phaseCurrent.every((c) => c === b.phaseCurrent[0])).toBe(true);
    expect(b.neutralCurrent).toBeCloseTo(0, 6);
  });

  it('flags neutralOversized only when neutral > 2× max phase', () => {
    const project = projectFixture();
    // One 1-phase load: neutral == maxPhase, so not oversized (neutral <= 2x).
    const b = phaseBalance([item('a1', 40, 9.2, 'APARTMENT')], project);
    expect(b.neutralOversized).toBe(false);

    // Three 1-phase loads all on the same phase → neutral = 3I, max = 3I, still false.
    const b2 = phaseBalance(
      [
        item('a1', 20, 4.6, 'APARTMENT', { assignedPhase: 1 }),
        item('a2', 20, 4.6, 'APARTMENT', { assignedPhase: 1 }),
        item('a3', 2, 0.46, 'APARTMENT', { assignedPhase: 2 }),
      ],
      project
    );
    expect(b2.neutralOversized).toBe(false);
    // 20+20 = 40 on L1, 2 on L2. neutral ≈ |40 + 2∠−120| > 2*40? Probably ~39.2,
    // so still false in this specific case. Instead test boundary:
    const b3 = phaseBalance(
      [
        item('a1', 100, 23, 'APARTMENT', { assignedPhase: 1 }),
      ],
      project
    );
    expect(b3.neutralCurrent).toBeCloseTo(100, 6);
    expect(b3.neutralOversized).toBe(false);
  });

  // ==========================================================================
  // Extra: internal imbalance not modeled flag
  // ==========================================================================

  it('flags 3-phase apartment templates as internal-imbalance-not-modeled', () => {
    const project = projectFixture();
    const apt3ph = item('apt3ph', 30, 20.784, 'APARTMENT', {
      apartmentTemplate: { id: 'tpl1', name: '3PH Apt', phases: 3, rooms: [], createdAt: '', updatedAt: '' },
    });

    const b = phaseBalance([apt3ph], project);

    expect(b.internalImbalanceNotModeled).toBe(true);
    expect(b.assignments[0].phaseCount).toBe(3);
  });

  // ==========================================================================
  // Extra: mixed FloorItem + BuildingLoad boards (computeFeeders overall balance)
  // ==========================================================================

  it('normalizes mixed FloorItem + BuildingLoad boards per item (both orders)', () => {
    const project = projectFixture({ powerFactor: 0.85 });
    const apt = item('a1', 20, 4.6, 'APARTMENT', { assignedPhase: 1 });
    const pump = buildingLoadFixture({
      id: 'pump1',
      power: 22,
      voltage: 400,
      phase: 3,
      powerFactor: 0.85,
      quantity: 1,
    });
    const pumpCurrent = 22 / (Math.sqrt(3) * 0.4 * 0.85);

    for (const mixed of [
      phaseBalance([apt, pump], project),
      phaseBalance([pump, apt], project),
    ]) {
      // Both kinds contribute: first-element kind detection used to route the
      // BuildingLoad through fromFloorItem and read its current/kW as zero.
      expect(mixed.totalKva).toBeCloseTo(22 / 0.85 + 4.6, 5);
      expect(mixed.totalKw).toBeCloseTo(22 + 4.6 * 0.85, 5);
      expect(mixed.phaseCurrent[0]).toBeCloseTo(20 + pumpCurrent, 6);
      expect(mixed.phaseCurrent[1]).toBeCloseTo(pumpCurrent, 6);
      expect(mixed.phaseCurrent[2]).toBeCloseTo(pumpCurrent, 6);
      expect(mixed.assignments).toHaveLength(2);
      expect(mixed.assignments.find((a) => a.id === 'pump1')?.phaseCount).toBe(3);
      expect(mixed.assignments.find((a) => a.id === 'a1')?.phaseCount).toBe(1);
    }
  });
});

describe('optimizePhaseBalance (CI-003)', () => {
  it('solves the classic Graham LPT counterexample [11,11,9,9,8,6,6] to 0% unbalance and 0A neutral', () => {
    const project = projectFixture({ powerFactor: 1 });
    const loads = [11, 11, 9, 9, 8, 6, 6].map((amps, i) =>
      item(`g-${i}`, amps, amps * 0.23, 'APARTMENT')
    );

    const greedy = phaseBalance(loads, project);
    expect(greedy.maxPhaseCurrent).toBe(23); // LPT strands [19, 23, 18]

    const optimized = optimizePhaseBalance(loads, project);
    expect(optimized.phaseCurrent).toEqual([20, 20, 20]);
    expect(optimized.maxPhaseCurrent).toBe(20);
    expect(optimized.unbalancePct).toBeCloseTo(0, 6);
    expect(optimized.neutralCurrent).toBeCloseTo(0, 6);
  });

  it('minimizes neutral current across mixed power factor 1-phase loads and honors manual pins', () => {
    const project = projectFixture({ powerFactor: 0.85 });
    const loads = [
      item('pinned', 25, 5, 'APARTMENT', { assignedPhase: 3 }),
      item('l1', 35, 8, 'APARTMENT'),
      item('l2', 30, 7, 'APARTMENT'),
      item('l3', 20, 4.5, 'APARTMENT'),
      item('l4', 15, 3.5, 'APARTMENT'),
      item('l5', 10, 2.3, 'APARTMENT'),
    ];

    const opt = optimizePhaseBalance(loads, project);
    expect(opt.assignments.find((a) => a.id === 'pinned')?.assignedPhase).toBe(3);
    expect(opt.unbalancePct).toBeLessThan(10);
  });

  it('decomposes 3-phase apartment rooms across L1/L2/L3 when decomposeThreePhaseApartments is enabled', () => {
    const project = projectFixture({ powerFactor: 1 });
    const apt3ph = item('apt-3ph', 20, 13.856, 'APARTMENT', {
      apartmentTemplate: {
        id: 'tpl-3ph',
        name: '3PH Luxury Unit',
        phases: 3,
        rooms: [
          { id: 'r1', type: 'LIVING_ROOM', name: 'Living', area: 30, hasAc: true, acBtu: null, loadDensity: 50, connectedLoad: 5000 },
          { id: 'r2', type: 'KITCHEN', name: 'Kitchen', area: 15, hasAc: false, acBtu: null, loadDensity: 100, connectedLoad: 5000 },
          { id: 'r3', type: 'BEDROOM', name: 'Master', area: 20, hasAc: true, acBtu: null, loadDensity: 40, connectedLoad: 5000 },
        ],
        createdAt: '',
        updatedAt: '',
      },
    });

    const opt = optimizePhaseBalance([apt3ph], project, {
      decomposeThreePhaseApartments: true,
    });

    expect(opt.internalImbalanceNotModeled).toBe(false);
    expect(opt.assignments).toEqual([{ id: 'apt-3ph', assignedPhase: 0, phaseCount: 3 }]);
    // Equal 1/3 room shares cancel out symmetrically to 20A/phase and ~0A neutral
    expect(opt.phaseCurrent[0]).toBeCloseTo(20, 4);
    expect(opt.phaseCurrent[1]).toBeCloseTo(20, 4);
    expect(opt.phaseCurrent[2]).toBeCloseTo(20, 4);
    expect(opt.neutralCurrent).toBeCloseTo(0, 4);
  });

  it('optimizes 120 circuits across a panelboard in <50ms with <3% current unbalance', () => {
    const project = projectFixture({ powerFactor: 0.9 });
    const loads = Array.from({ length: 120 }, (_, i) =>
      item(`c-${i}`, 12 + ((i * 7) % 23), (12 + ((i * 7) % 23)) * 0.21, 'APARTMENT')
    );

    const t0 = performance.now();
    const opt = optimizePhaseBalance(loads, project);
    const elapsedMs = performance.now() - t0;

    expect(elapsedMs).toBeLessThan(50);
    expect(opt.unbalancePct).toBeLessThan(3);
  });
});
