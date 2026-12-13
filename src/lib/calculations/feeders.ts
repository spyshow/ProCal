import {
  sizeCableAndBreaker,
  parseCableSize,
  getItemCableLength,
  getBuildingLoadCableLength,
  getRiserCableLength,
  evaluateCableProtection,
} from "./cables";
import { phaseBalance } from "./phaseBalance";
import { codeOf } from "./codes";
import { calculateShortCircuitCurrent, calculateIscWithCable, getTypicalImpedance } from "./shortCircuit";
import { verifyCoordination, suggestAlternativeBreaker, type BreakerCurveSettings } from "./selectivity";
import { calculateThreePhaseCurrent, sizeTransformer } from "./loads";
import type { Building, BuildingLoad, FloorItem, PanelFeeder, Project, FallbackType, GenericBreakerSpec } from "@/types";

/**
 * Equipment catalog entry — a breaker/MCCB/ACB model from /api/equipment.
 * Shared between the panel page and the breaker schedule page so the helper
 * can accept equipment via dependency injection rather than calling a hook.
 */
export interface EquipmentItem {
  id: string;
  category: string; // 'MCCB' | 'ACB' | 'MCB' | ...
  manufacturer: string;
  familyId: string | null;
  familyName: string | null;
  series: string;
  model: string;
  ratedCurrent: number;
  poles: number;
  /** Icu in kA. Null when the catalog entry has no recorded breaking capacity
   *  (missing spreadsheet column / legacy row) — treated as "cannot prove
   *  compliance" until a compliant device is found for the required fault. */
  breakingCapacity: number | null;
  tripUnit: string | null;
  settingsJson: string | null;
}

/**
 * Result returned by the family-aware breaker finder.
 */
export interface FoundBreaker {
  model: string | null;
  manufacturer: string | null;
  familyName: string | null;
  ratedCurrent: number | null;
  /** Icu in kA of the matched catalog device; null for generic specs. */
  breakingCapacity?: number | null;
  fallback: boolean;
  fallbackType: FallbackType;
  genericSpec?: GenericBreakerSpec;
}

/**
 * Three-phase classification for a FloorItem.
 *
 * Mirrors the per-item-type derivation in the API routes
 * (floors/[id]/items/route.ts:62,88,114) so every view agrees:
 *   APARTMENT  → apartmentTemplate.phases === 3
 *   LIBRARY    → loadLibraryItem.phase === 3
 *   MANUAL     → true (SERVICE/PUMP/ELEVATOR panels are 3-phase by default)
 *
 * This is the single source of truth — panel, breaker-schedule,
 * cable-schedule, and the API routes all use it. No more per-page re-derivation.
 */
export function isThreePhaseForItem(item: FloorItem): boolean {
  // Apartment: derive from the template's phase count (default 1 if missing).
  if (item.type === "APARTMENT") {
    return (item.apartmentTemplate?.phases ?? 1) === 3;
  }
  // Load Library item: derive from its declared phase (default 1).
  if (item.loadLibraryItem) {
    return item.loadLibraryItem.phase === 3;
  }
  // Manual kW entry (SERVICE_PANEL / PUMP_PANEL / ELEVATOR_PANEL): 3-phase.
  return true;
}

/**
 * Per-item-type phase count, the BuildingLoad variant. A building load is
 * always backed by a LoadLibraryItem (elevator, pump, AC, fire pump), so its
 * phase comes from `loadLibraryItem.phase` (default 3 — building mechanical
 * loads are 3-phase by convention; a 1-phase library item overrides).
 */
export function isThreePhaseForBuildingLoad(load: BuildingLoad): boolean {
  return (load.loadLibraryItem?.phase ?? 3) === 3;
}

/**
 * Per-item power-factor DISPLACEMENT angle (radians) for the vector neutral-
 * current decomposition. This is the per-item half of the total angle; the
 * 120° phase offset (L1=0°, L2=−120°, L3=+120°) is applied by the caller
 * (phaseBalance.ts), NOT here — this helper is a per-item property, parallel
 * to isThreePhaseForItem.
 *
 * PF-source is the single source of truth (eng-review issue 4 / D6), mirroring
 * isThreePhaseForItem so type→PF-source lives in one place:
 *   APARTMENT / MANUAL FloorItem → Project.powerFactor (not stored per-item)
 *   LIBRARY FloorItem             → loadLibraryItem.powerFactor
 *   BuildingLoad (always library) → loadLibraryItem.powerFactor
 *
 * ProCal does not store leading-vs-lagging, so displacement is assumed LAGGING
 * (positive angle, the motor/resistive default). The total angle fed to the
 * vector sum = phaseOffset + displacement.
 *
 * Returns 0 for PF >= 1 (resistive) or missing PF (treated as resistive).
 */
export function pfAngleForItem(
  item: FloorItem,
  project: Project
): number {
  const pf = pfForFloorItem(item, project);
  return displacementAngle(pf);
}

export function pfAngleForBuildingLoad(load: BuildingLoad): number {
  const pf = load.loadLibraryItem?.powerFactor ?? 1;
  return displacementAngle(pf);
}

/** Resolve the power factor for a FloorItem from the correct source. */
export function pfForFloorItem(item: FloorItem, project: Project): number {
  // Apartment template + manual kW entry: PF comes from the project (default 0.85),
  // NOT stored per-item on FloorItem/ApartmentTemplate. See design doc §input contract.
  if (item.type === "APARTMENT" || !item.loadLibraryItem) {
    return project.powerFactor ?? 0.85;
  }
  // Library item (3-phase or 1-phase): its own declared power factor.
  return item.loadLibraryItem.powerFactor ?? 1;
}

/** arccos(PF) displacement angle in radians; clamped to [0, π/2). */
function displacementAngle(pf: number): number {
  if (!pf || pf <= 0) return 0;
  return Math.acos(Math.min(Math.max(pf, -1), 1));
}

/**
 * Per-phase fields for ONE feeder, projected from the BOARD-RESOLVED phase.
 * For 3-phase loads this is the same board-level spread (the load spans all
 * three phases). For 1-phase loads we honor `resolvedPhase` (the phase this
 * load was assigned to by the floor/building balance, or its persisted
 * assignedPhase) so each feeder's L-column matches the board's real
 * distribution — summing L1/L2/L3 across feeders then equals the board
 * aggregate. A null resolvedPhase (single-item call site) falls back to L1.
 */
function oneItemPhaseFields(
  item: FloorItem | BuildingLoad,
  project: Project,
  resolvedPhase: number | null
): Pick<
  PanelFeeder,
  | "phaseCurrent"
  | "phaseKva"
  | "phaseKw"
  | "neutralCurrent"
  | "unbalancePct"
  | "imbalanced"
  | "neutralOversized"
  | "internalImbalanceNotModeled"
> {
  const withPhase =
    resolvedPhase && resolvedPhase >= 1 && resolvedPhase <= 3
      ? ({ ...item, assignedPhase: resolvedPhase } as FloorItem | BuildingLoad)
      : item;
  const b = phaseBalance([withPhase], project);
  return {
    phaseCurrent: b.phaseCurrent,
    phaseKva: b.phaseKva,
    phaseKw: b.phaseKw,
    neutralCurrent: b.neutralCurrent,
    unbalancePct: b.unbalancePct,
    imbalanced: b.imbalanced,
    neutralOversized: b.neutralOversized,
    internalImbalanceNotModeled: b.internalImbalanceNotModeled,
  };
}

/**
 * Project-level default breaker family IDs by category.
 */
export interface DefaultFamilies {
  ACB?: string;
  MCCB?: string;
  MCB?: string;
}

/**
 * Returns the smallest equipment entry whose ratedCurrent >= the breaker size,
 * filtered by category and poles. When a default family is provided, prefer
 * models from that family; otherwise fall back across same-brand families,
 * other brands, and finally generic specifications.
 */
export type FindBreaker = (
  currentRating: number,
  category: "ACB" | "MCCB" | "MCB",
  poles: 1 | 3,
  options?: {
    familyId?: string;
    manufacturer?: string; // fallback manufacturer when familyId is omitted
    /** Prospective fault current (kA) at the device location; catalog
     *  candidates with Icu below it are skipped when a compliant one exists. */
    requiredIcuKa?: number;
    /** True only when the user explicitly set an override/manual rating plug on an adjustable MCCB. */
    manualRating?: boolean;
  }
) => FoundBreaker;

/**
 * Build a model display string from matched equipment.
 */
function formatBreakerModel(item: EquipmentItem, targetRating?: number, isManualRating?: boolean): string {
  let modelStr = item.model;
  if (isManualRating && item.category === 'MCCB' && targetRating && targetRating !== item.ratedCurrent) {
    modelStr = item.model.replace(new RegExp(`\\b${item.ratedCurrent}A?\\b`, 'i'), `${targetRating}A`);
  }
  const parts: string[] = [];
  if (item.manufacturer && !modelStr.startsWith(item.manufacturer)) {
    parts.push(item.manufacturer);
  }
  if (
    item.series &&
    !modelStr.toLowerCase().includes(item.series.toLowerCase()) &&
    (!parts.length || !parts[parts.length - 1].toLowerCase().includes(item.series.toLowerCase()))
  ) {
    parts.push(item.series);
  }
  parts.push(modelStr);
  return parts.join(' ').trim();
}

/**
 * Find the smallest matching breaker model using a 4-tier search pipeline:
 * 1. Tier 1: Search the specific selected Family (SAME_FAMILY)
 * 2. Tier 2: Search other families of the same brand (OTHER_FAMILY)
 * 3. Tier 3: Search other active brands in the catalog (OTHER_BRAND)
 * 4. Tier 4: Generate a detailed generic engineering specification (GENERIC_SPEC)
 */
export function createFindBreaker(
  equipment: EquipmentItem[],
  defaultFamilies?: DefaultFamilies,
  preferredManufacturer?: string
): FindBreaker {
  return (currentRating, category, poles, options = {}) => {
    const requestedFamilyId = options.familyId ?? defaultFamilies?.[category];
    const familyItem = requestedFamilyId
      ? equipment.find((e) => e.familyId === requestedFamilyId)
      : undefined;

    const familyManufacturer = familyItem?.manufacturer;

    const matchPoles = (e: EquipmentItem, cat: "ACB" | "MCCB" | "MCB") => {
      if (cat === "MCB") {
        return poles === 1 ? e.poles <= 2 : e.poles === 3;
      }
      return poles === 1 ? e.poles <= 3 : e.poles === 3;
    };

    const findInSubset = (
      items: EquipmentItem[],
      cat: "ACB" | "MCCB" | "MCB",
      requiredIcu?: number
    ): EquipmentItem | null => {
      // Several catalog entries can share a rating (e.g. ABB XT2 N/S/H/L/V).
      // Among them prefer the lowest breaking capacity that still meets the
      // required (or default minimum) Icu; if none does, the highest available.
      const icuFloor = requiredIcu ?? (cat === "ACB" ? 50 : cat === "MCCB" ? 36 : 10);
      const icuOf = (e: EquipmentItem) => e.breakingCapacity ?? 0;
      const icuRank = (e: EquipmentItem) =>
        icuOf(e) >= icuFloor ? icuOf(e) : 1e6 - icuOf(e);
      return (
        items
          .filter(
            (e) =>
              e.category === cat &&
              matchPoles(e, cat) &&
              e.ratedCurrent >= currentRating &&
              // A null Icu cannot prove compliance, so it is skipped when a
              // required fault level is given (matches the `?? 0` semantics of
              // the old `undefined >= n` comparison).
              (requiredIcu === undefined || (e.breakingCapacity ?? 0) >= requiredIcu)
          )
          .sort((a, b) => a.ratedCurrent - b.ratedCurrent || icuRank(a) - icuRank(b))[0] || null
      );
    };

    // When a prospective fault current is given, prefer catalog devices whose
    // Icu covers it; only fall back to a lower-Icu device when nothing
    // compliant exists, so the shortfall stays visible for icuOk reporting.
    const requiredIcuKa =
      options.requiredIcuKa !== undefined && options.requiredIcuKa > 0
        ? options.requiredIcuKa
        : undefined;

    // Categories to attempt if rating exceeds or falls below standard category limits
    const categoriesToAttempt: ("ACB" | "MCCB" | "MCB")[] = [category];
    if (category === "MCB" && (currentRating > 63 || (requiredIcuKa && requiredIcuKa > 10))) {
      categoriesToAttempt.push("MCCB");
    }
    if (category === "MCCB" && currentRating <= 63) {
      categoriesToAttempt.push("MCB");
    }
    if ((category === "MCB" || category === "MCCB") && currentRating > 630) {
      categoriesToAttempt.push("ACB");
    }

    const preferredBrand = (
      options.manufacturer ??
      familyManufacturer ??
      (preferredManufacturer && preferredManufacturer !== "MIXED" ? preferredManufacturer : undefined)
    )?.toUpperCase();

    // Tiers 1–3 over the equipment catalog. When requiredIcu is given, only
    // devices whose breaking capacity covers it are considered.
    const searchCatalog = (requiredIcu?: number): FoundBreaker | null => {
      // ---------------------------------------------------------------
      // Tier 1: Search the specific selected Family (SAME_FAMILY)
      // ---------------------------------------------------------------
      let tier1Match: EquipmentItem | null = null;
      if (requestedFamilyId) {
        for (const cat of categoriesToAttempt) {
          const match = findInSubset(
            equipment.filter((e) => e.familyId === requestedFamilyId),
            cat,
            requiredIcu
          );
          if (match) {
            tier1Match = match;
            break;
          }
        }
      }

      if (tier1Match && tier1Match.ratedCurrent === currentRating) {
        return {
          model: formatBreakerModel(tier1Match, currentRating, options.manualRating),
          manufacturer: tier1Match.manufacturer,
          familyName: tier1Match.familyName,
          ratedCurrent: tier1Match.ratedCurrent,
          breakingCapacity: tier1Match.breakingCapacity ?? null,
          fallback: false,
          fallbackType: 'SAME_FAMILY',
        };
      }

      // ---------------------------------------------------------------
      // Tier 2: Search other families of the SAME BRAND (OTHER_FAMILY)
      // ---------------------------------------------------------------
      let tier2Match: EquipmentItem | null = null;
      if (preferredBrand) {
        for (const cat of categoriesToAttempt) {
          const match = findInSubset(
            equipment.filter(
              (e) =>
                e.manufacturer.toUpperCase() === preferredBrand &&
                (!requestedFamilyId || e.familyId !== requestedFamilyId)
            ),
            cat,
            requiredIcu
          );
          if (match) {
            tier2Match = match;
            break;
          }
        }
      }

      if (tier1Match) {
        // If Tier 2 has a significantly closer rating to what was requested (e.g. 50A vs 100A), prefer Tier 2
        if (tier2Match && tier2Match.ratedCurrent < tier1Match.ratedCurrent) {
          return {
            model: formatBreakerModel(tier2Match, currentRating, options.manualRating),
            manufacturer: tier2Match.manufacturer,
            familyName: tier2Match.familyName,
            ratedCurrent: tier2Match.ratedCurrent,
            breakingCapacity: tier2Match.breakingCapacity ?? null,
            fallback: true,
            fallbackType: 'OTHER_FAMILY',
          };
        }
        return {
          model: formatBreakerModel(tier1Match, currentRating, options.manualRating),
          manufacturer: tier1Match.manufacturer,
          familyName: tier1Match.familyName,
          ratedCurrent: tier1Match.ratedCurrent,
          breakingCapacity: tier1Match.breakingCapacity ?? null,
          fallback: false,
          fallbackType: 'SAME_FAMILY',
        };
      }

      if (tier2Match) {
        return {
          model: formatBreakerModel(tier2Match, currentRating, options.manualRating),
          manufacturer: tier2Match.manufacturer,
          familyName: tier2Match.familyName,
          ratedCurrent: tier2Match.ratedCurrent,
          breakingCapacity: tier2Match.breakingCapacity ?? null,
          fallback: true,
          fallbackType: 'OTHER_FAMILY',
        };
      }

      // ---------------------------------------------------------------
      // Tier 3: Search OTHER BRANDS in the catalog (OTHER_BRAND)
      // ---------------------------------------------------------------
      for (const cat of categoriesToAttempt) {
        const match = findInSubset(
          equipment.filter(
            (e) => !preferredBrand || e.manufacturer.toUpperCase() !== preferredBrand
          ),
          cat,
          requiredIcu
        );
        if (match) {
          return {
            model: formatBreakerModel(match, currentRating, options.manualRating),
            manufacturer: match.manufacturer,
            familyName: match.familyName,
            ratedCurrent: match.ratedCurrent,
            breakingCapacity: match.breakingCapacity ?? null,
            fallback: true,
            fallbackType: 'OTHER_BRAND',
          };
        }
      }

      return null;
    };

    const catalogMatch =
      (requiredIcuKa !== undefined ? searchCatalog(requiredIcuKa) : null) ??
      searchCatalog();
    if (catalogMatch) return catalogMatch;

    // -----------------------------------------------------------------
    // Tier 4: Generic Engineering Specification (GENERIC_SPEC)
    // -----------------------------------------------------------------
    const effectiveCategory: 'ACB' | 'MCCB' | 'MCB' =
      currentRating >= 630 ? 'ACB' : currentRating > 63 ? 'MCCB' : category;
    const requiredIcu = Math.max(
      effectiveCategory === 'ACB' ? 50 : effectiveCategory === 'MCCB' ? 36 : 10,
      Math.ceil(requiredIcuKa ?? 0)
    );
    const tripUnitType =
      effectiveCategory === 'ACB'
        ? 'Electronic LSI / LSIG (Adjustable Ir, Isd, tsd, Ii)'
        : effectiveCategory === 'MCCB'
        ? currentRating >= 160
          ? 'Electronic LSI (Adjustable Ir, Isd, tsd)'
          : 'Thermal-Magnetic (Fixed / Adjustable TMD)'
        : 'Thermal-Magnetic Type C (IEC 60898-1)';
    const standard =
      effectiveCategory === 'MCB' ? 'IEC 60898-1 / IEC 60947-2' : 'IEC 60947-2';

    const genericSpec: GenericBreakerSpec = {
      ratingAmps: currentRating,
      category: effectiveCategory,
      poles: poles === 1 ? (effectiveCategory === 'MCB' ? 1 : 3) : 3,
      requiredIcuKa: requiredIcu,
      tripUnitType,
      standard,
      procurementNotes: `Procure ${currentRating}A ${effectiveCategory} ${poles === 1 && effectiveCategory === 'MCB' ? '1P' : '3P'} breaker compliant with ${standard}, min Icu=${requiredIcu}kA, trip unit: ${tripUnitType}.`,
    };

    return {
      model: `Generic ${effectiveCategory} ${currentRating}A ${poles === 1 && effectiveCategory === 'MCB' ? '1P' : '3P'} (${requiredIcu}kA)`,
      manufacturer: null,
      familyName: null,
      ratedCurrent: currentRating,
      breakingCapacity: null,
      fallback: true,
      fallbackType: 'GENERIC_SPEC',
      genericSpec,
    };
  };
}

/**
 * Resolve the breaker category for a FloorItem based on its type/role.
 *
 * Feeder category routing:
 *   Main incomer          → ACB (computed outside this helper)
 *   Sub-panel riser       → MCCB
 *   Building service load → MCCB
 *   Apartment             → MCB
 *   Other end-load        → MCB
 */
function categoryForFloorItem(
  item: FloorItem,
  currentOrBreakerSize?: number,
  isInsideSubPanel?: boolean
): "ACB" | "MCCB" | "MCB" {
  const size = currentOrBreakerSize ?? item.calculatedCurrent;
  if (size >= 630) return "ACB";

  // Inside a subpanel (SMDB / SDB):
  // All outgoing circuits <= 63A (apartments, lighting, power, service boards) default to domestic MCB.
  // Only heavy equipment (> 63A or high-power 3-phase motor loads like pumps/elevators) uses an MCCB.
  if (isInsideSubPanel) {
    if (size > 63 || item.type === "PUMP_PANEL" || item.type === "ELEVATOR_PANEL") {
      return "MCCB";
    }
    return "MCB";
  }

  // Directly fed from MDB (no subpanel):
  // Apartments default to MCB if <= 63A.
  if (item.type === "APARTMENT" && size <= 63) {
    return "MCB";
  }

  // Directly fed service panels, pump panels, elevator panels, or loads > 63A route to MCCB
  if (
    size > 63 ||
    item.type === "SERVICE_PANEL" ||
    item.type === "PUMP_PANEL" ||
    item.type === "ELEVATOR_PANEL"
  ) {
    return "MCCB";
  }

  return "MCB";
}

/**
 * Build a PanelFeeder from a per-item current, deriving three-phase via the
 * shared rule and looking up a breaker model through the injected finder.
 * The feeder name carries the floor prefix (e.g. "F0 – Apt A") so it is
 * unique within a building and the floor can be read back from the name.
 */
function feederFromItem(
  item: FloorItem,
  floorNumber: number,
  findBreaker: FindBreaker,
  project: Project,
  resolvedPhase: number | null = null,
  floorDesignId?: string,
  isInsideSubPanel?: boolean
): PanelFeeder {
  const isThreePhase = isThreePhaseForItem(item);
  const insulation = (item.cableInsulation as "PVC" | "XLPE") ?? "XLPE";
  const material = (item.cableMaterial as "copper" | "aluminum") ?? "copper";
  const ambientTemp = item.ambientTemp ?? project.ambientTemp ?? 30;
  const groupingCount = item.groupingCount ?? project.groupingCount ?? 1;
  const installMethod = item.installMethod ?? undefined;
  // Project's code decides the breaker-rating catalog (NEC 240.6(A) vs IEC).
  const code = codeOf(project.calculationStandard);
  const pf = Math.max(0.1, Math.min(1, pfForFloorItem(item, project) || 0.85));
  const connectedKva = item.calculatedConnectedLoad ?? 0;
  // Branch protection sizes to the design load current (calculatedCurrent).
  // When calculatedCurrent is not yet populated (e.g. before first recalculation),
  // derive directly from connected apparent load (kVA) without dividing by PF.
  const designCurrent =
    item.calculatedCurrent > 0
      ? item.calculatedCurrent
      : connectedKva > 0
        ? isThreePhase
          ? connectedKva / (Math.sqrt(3) * (project.voltage / 1000))
          : connectedKva / (project.voltage / Math.sqrt(3) / 1000)
        : 0;
  const sizing = sizeCableAndBreaker(designCurrent, isThreePhase, {
    material,
    insulation,
    ambientTemp,
    groupingCount,
    installMethod,
    code,
  });
  const manualBreaker = item.breakerSize ? parseInt(item.breakerSize.replace(/[^\d.]/g, ''), 10) : null;
  const targetBreaker = manualBreaker && !isNaN(manualBreaker) ? manualBreaker : sizing.breakerSize;
  const category = categoryForFloorItem(item, targetBreaker, isInsideSubPanel);
  const poles: 1 | 3 = isThreePhase ? 3 : 1;
  const match = findBreaker(targetBreaker, category, poles, { manualRating: !!manualBreaker });
  // If the user specified an explicit breaker rating (e.g. 200A), honor that rating.
  // Otherwise if auto-sizing, use the catalog frame if larger than the calculated breaker size.
  const actualBreakerSize = manualBreaker && !isNaN(manualBreaker)
    ? manualBreaker
    : Math.max(targetBreaker, match.ratedCurrent ?? 0);
  const finalSizing =
    actualBreakerSize > sizing.breakerSize
      ? sizeCableAndBreaker(actualBreakerSize, isThreePhase, {
          material,
          insulation,
          ambientTemp,
          groupingCount,
          installMethod,
          code,
        })
      : sizing;
  const parsedItemCable = parseCableSize(item.cableSize);
  const effectiveCableSize = parsedItemCable?.size ?? finalSizing.cableSize;
  const cableInputForEval = item.cableSize ?? finalSizing.formattedCableSize;
  const protEval = evaluateCableProtection(cableInputForEval, actualBreakerSize, isThreePhase, {
    material,
    insulation,
    ambientTemp,
    groupingCount,
    installMethod,
    code,
  });

  const warnings = [
    ...sizing.warnings,
    ...finalSizing.warnings,
    ...protEval.warnings,
    ...(manualBreaker && !isNaN(manualBreaker) && manualBreaker < designCurrent - 1e-9
      ? [`Manual breaker ${manualBreaker} A is below the ${designCurrent.toFixed(1)} A load current — continuous overload risk (Ib > In).`]
      : []),
  ];

  const isBreakerUpsized = actualBreakerSize > sizing.breakerSize;
  const upsizeReason = isBreakerUpsized
    ? `Sized to ${actualBreakerSize}A (exceeds minimal ${sizing.breakerSize}A rating): Selected catalog frame rating for ${item.calculatedCurrent.toFixed(1)}A load.`
    : undefined;

  return {
    name: `F${floorNumber} – ${item.name}`,
    type: item.type,
    category,
    current: item.calculatedCurrent,
    designCurrent,
    breakerSize: actualBreakerSize,
    baseBreakerSize: sizing.breakerSize,
    isBreakerUpsized,
    upsizeReason,
    warnings,
    cableSize: effectiveCableSize,
    parallelRuns: protEval.parallelRuns,
    formattedCableSize: protEval.formattedCableSize,
    cableIz: protEval.deratedAmpacity,
    isUnderProtected: protEval.isUnderProtected,
    recommendedCableSize: protEval.recommendedCableSizeMm2,
    recommendedCableSizeFormatted: protEval.recommendedCableSizeFormatted,
    breakerModel:
      match.model ??
      `${match.manufacturer ? match.manufacturer + " " : ""}${match.familyName ? match.familyName + " " : ""}${category} ${actualBreakerSize}`.trim(),
    manufacturer: match.manufacturer,
    familyName: match.familyName,
    fallback: match.fallback,
    fallbackType: match.fallbackType,
    genericSpec: match.genericSpec,
    breakingCapacityKa: match.breakingCapacity ?? null,
    isThreePhase,
    powerFactor: pf,
    demandKva: item.calculatedMaxDemand,
    demandKw: item.calculatedMaxDemand * pf,
    assignedPhase: item.assignedPhase ?? null,
    itemId: item.id,
    floorDesignId: floorDesignId ?? item.floorDesignId,
    ...oneItemPhaseFields(item, project, resolvedPhase),
  };
}

/**
 * Building-load feeder (elevator, water pump, fire pump, split AC, central AC).
 * These are mechanical loads sized from the attached LoadLibraryItem's power × quantity.
 * `current` and `isThreePhase` are computed by the caller from the library item so a
 * 1-phase library item stays 1-phase; routing is MCCB (or MCB for <=63A).
 */
function feederFromBuildingLoad(
  name: string,
  type: string,
  current: number,
  isThreePhase: boolean,
  findBreaker: FindBreaker,
  project: Project,
  load: BuildingLoad,
  resolvedPhase: number | null = null
): PanelFeeder | null {
  if (current <= 0) return null;
  const insulation = (load.cableInsulation as "PVC" | "XLPE") ?? "XLPE";
  const material = (load.cableMaterial as "copper" | "aluminum") ?? "copper";
  const ambientTemp = load.ambientTemp ?? project.ambientTemp ?? 30;
  const groupingCount = load.groupingCount ?? project.groupingCount ?? 1;
  const installMethod = load.installMethod ?? undefined;
  const code = codeOf(project.calculationStandard);

  const categoryUpper = (load.loadLibraryItem?.category ?? '').toUpperCase();
  const nameUpper = (name || '').toUpperCase();
  const typeUpper = (type || '').toUpperCase();
  const isFirePump =
    categoryUpper.includes('FIRE') ||
    nameUpper.includes('FIRE') ||
    typeUpper.includes('FIRE');
  const isMotor =
    isFirePump ||
    ['PUMP', 'MOTOR', 'ELEVATOR'].some((k) =>
      categoryUpper.includes(k) || nameUpper.includes(k) || typeUpper.includes(k)
    ) ||
    (current <= 63 && ['HVAC', 'AC', 'AIR CONDITION', 'CHILLER', 'COMPRESSOR'].some((k) =>
      categoryUpper.includes(k) || nameUpper.includes(k)
    )) ||
    (load.loadLibraryItem?.startingCurrent != null &&
      load.loadLibraryItem.startingCurrent > 2 * current);

  // Motor branch circuit conductors must be sized for >= 125% of FLA (IEC 60947-4-1 / NEC 430.22)
  const designCurrent = isMotor ? current * 1.25 : current;

  const sizing = sizeCableAndBreaker(designCurrent, isThreePhase, {
    material,
    insulation,
    ambientTemp,
    groupingCount,
    installMethod,
    code,
  });
  const manualBreaker = load.breakerSize ? parseInt(load.breakerSize.replace(/[^\d.]/g, ''), 10) : null;
  const targetBreaker = manualBreaker && !isNaN(manualBreaker) ? manualBreaker : sizing.breakerSize;
  const category: "ACB" | "MCCB" | "MCB" = targetBreaker >= 630 ? "ACB" : targetBreaker > 63 ? "MCCB" : "MCB";
  const poles: 1 | 3 = isThreePhase ? 3 : 1;
  const match = findBreaker(targetBreaker, category, poles, { manualRating: !!manualBreaker });
  const actualBreakerSize = manualBreaker && !isNaN(manualBreaker)
    ? manualBreaker
    : Math.max(targetBreaker, match.ratedCurrent ?? 0);
  const finalSizing =
    actualBreakerSize > sizing.breakerSize
      ? sizeCableAndBreaker(actualBreakerSize, isThreePhase, {
          material,
          insulation,
          ambientTemp,
          groupingCount,
          installMethod,
          code,
        })
      : sizing;
  const parsedLoadCable = parseCableSize(load.cableSize);
  const effectiveCableSize = parsedLoadCable?.size ?? finalSizing.cableSize;
  const cableInputForEval = load.cableSize ?? finalSizing.formattedCableSize;
  const protEval = evaluateCableProtection(cableInputForEval, actualBreakerSize, isThreePhase, {
    material,
    insulation,
    ambientTemp,
    groupingCount,
    installMethod,
    code,
  });

  const warnings = [
    ...sizing.warnings,
    ...finalSizing.warnings,
    ...protEval.warnings,
    ...(isFirePump
      ? [`Fire pump branch circuit: overcurrent protection sized for locked-rotor inrush and continuous duty per NFPA 20 §9.2 / IEC 60364-5-56.`]
      : isMotor
      ? [`Motor / mechanical load: conductor sized for 125% FLA (${designCurrent.toFixed(1)} A) per IEC 60947-4-1 / NEC 430.22.`]
      : []),
    ...(manualBreaker && !isNaN(manualBreaker) && manualBreaker < designCurrent - 1e-9
      ? [`Manual breaker ${manualBreaker} A is below the ${designCurrent.toFixed(1)} A design current — continuous overload risk (Ib > In).`]
      : []),
  ];

  const isBreakerUpsized = actualBreakerSize > sizing.breakerSize || isMotor;
  const upsizeReason = isFirePump
    ? `Sized to ${actualBreakerSize}A for Fire Pump locked-rotor & continuous duty (125% FLA = ${designCurrent.toFixed(1)}A) per NFPA 20 §9.2 and IEC 60364-5-56.`
    : isMotor
    ? `Sized to ${actualBreakerSize}A for motor continuous duty (125% FLA = ${designCurrent.toFixed(1)}A) per IEC 60947-4-1 / NEC 430.22.`
    : actualBreakerSize > sizing.breakerSize
    ? `Sized to ${actualBreakerSize}A (exceeds minimal ${sizing.breakerSize}A rating): Selected catalog frame rating with electronic trip unit protection for ${designCurrent.toFixed(1)}A design current.`
    : undefined;

  return {
    name,
    type,
    category,
    current,
    designCurrent: parseFloat(designCurrent.toFixed(1)),
    breakerSize: actualBreakerSize,
    baseBreakerSize: sizing.breakerSize,
    isBreakerUpsized,
    upsizeReason,
    warnings,
    cableSize: effectiveCableSize,
    parallelRuns: protEval.parallelRuns,
    formattedCableSize: protEval.formattedCableSize,
    cableIz: protEval.deratedAmpacity,
    isUnderProtected: protEval.isUnderProtected,
    recommendedCableSize: protEval.recommendedCableSizeMm2,
    recommendedCableSizeFormatted: protEval.recommendedCableSizeFormatted,
    breakerModel:
      match.model ??
      `${match.manufacturer ? match.manufacturer + " " : ""}${match.familyName ? match.familyName + " " : ""}${category} ${actualBreakerSize}`.trim(),
    manufacturer: match.manufacturer,
    familyName: match.familyName,
    fallback: match.fallback,
    fallbackType: match.fallbackType,
    genericSpec: match.genericSpec,
    breakingCapacityKa: match.breakingCapacity ?? null,
    isThreePhase,
    powerFactor: load.loadLibraryItem?.powerFactor ?? project.powerFactor,
    demandKva:
      ((load.loadLibraryItem?.power ?? 0) * load.quantity * (load.loadLibraryItem?.demandFactor ?? 1)) /
      Math.max(0.1, load.loadLibraryItem?.powerFactor ?? project.powerFactor ?? 0.85),
    demandKw: (load.loadLibraryItem?.power ?? 0) * load.quantity * (load.loadLibraryItem?.demandFactor ?? 1),
    assignedPhase: load.assignedPhase ?? null,
    buildingLoadId: load.id,
    ...oneItemPhaseFields(load, project, resolvedPhase),
  };
}

export interface ComputeFeedersResult {
  /** MDB outgoing feeders: per-floor (SMDB for sub-panel floors, else apartments) + building loads. */
  mdbFeeders: PanelFeeder[];
  /** SMDB outgoing feeders for a single floor (its apartments/loads). */
  smdbFeeders: (floorNumber: number) => PanelFeeder[];
  /** Floor numbers that have sub-panels — drives the SMDB floor selector. */
  smdbFloorNumbers: number[];
  /** Sized main incomer breaker curve settings for this building. */
  mainIncomerSettings: BreakerCurveSettings;
  /** Whether the main incomer's Icu covers the transformer-terminal fault current. */
  mainIncomerIcuOk: boolean;
  /** Per-run cross-section (mm²) of the incomer cable, re-sized to the catalog breaker frame. */
  mainCableSize: number;
  /** Parallel runs of the incomer cable. */
  mainParallelRuns: number;
  /** Derated ampacity (Iz) of the incomer cable — must be >= mainBreakerIn. */
  mainCableIz: number;
  /** True when the incomer cable's Iz is below the breaker rating In (IEC
   *  60364-5-52 violation) — only reachable via the catalog-exhausted fallback. */
  mainCableUnderProtected: boolean;
  /** Actual catalog breaker rating (In) of the main incomer. */
  mainBreakerIn: number;
  /** Design load current (A) for the whole building incoming supply. */
  mainIncomerCurrent: number;
  /** Icu (kA) of the selected main incomer device; null when generic/unknown. */
  mainBreakingCapacityKa: number | null;
  /** Prospective secondary short-circuit current (kA) at the main incomer. */
  transformerIscKa: number;
  /** Vector sum neutral current (A) for the main incoming supply. */
  mainNeutralCurrent?: number;
  /** Sized or specified transformer rating (kVA) for this building's supply. */
  transformerSizeKva: number;
}

/**
 * Compute the outgoing feeders for a building's MDB and any SMDB floor.
 *
 * Pure function: takes the building, project, an equipment finder (dependency-
 * injected so it stays free of React hooks), and returns feeders + the list of
 * sub-panel floor numbers. Main-incomer and transformer sizing stay in the
 * panel page (they have no analog in the breaker schedule).
 *
 * Feeder category routing:
 *   ┌─────────────────────────────┐
 *   │ Main incomer          → ACB │  (computed in panel/page.tsx)
 *   │ Sub-panel riser       → MCCB│  (floorTotalCurrent aggregated)
 *   │ Building service load → MCCB│  (SERVICE/PUMP/ELEVATOR panels)
 *   │ Apartment / end-load  → MCB │  (feederFromItem)
 *   └─────────────────────────────┘
 */
export function computeFeeders(
  building: Building,
  project: Project,
  findBreaker: FindBreaker
): ComputeFeedersResult {
  const mdbFeeders: PanelFeeder[] = [];
  // Project's code decides the breaker-rating catalog (NEC 240.6(A) vs IEC).
  const code = codeOf(project.calculationStandard);

  const allItems = [
    ...building.floorDesigns.flatMap((fd) => fd.items),
    ...(building.buildingLoads ?? []),
  ];
  const overallBalance = phaseBalance(allItems, project);

  for (const fd of building.floorDesigns) {
    // Per-phase balance for this floor. 3-phase loads split equally; 1-phase
    // loads auto-assign or use the persisted assignedPhase. We use the MAX
    // loaded phase current (not the lumped sum) to size the riser/breaker.
    const floorBalance = phaseBalance(fd.items, project);

    if (fd.hasFloorSubPanels) {
      // Floor has a sub-panel → one SMDB feeder for the whole floor.
      // The riser is ALWAYS 3-phase/3-pole off the MDB bus, even when every
      // downstream item is 1-phase. The gear exists; current on unloaded phases
      // is zero, but the cable is still a 3-phase 4-wire set. Sizing therefore
      // uses the 3-phase cable table (conservative for the physical cable) and
      // the max-loaded phase current as the design current. (eng-review §note)
      const floorCurrent = floorBalance.maxPhaseCurrent;
      const riserIsThreePhase = true;
      const riserPoles: 1 | 3 = 3;
      const riserInsulation = (fd.riserCableInsulation as "PVC" | "XLPE") ?? "XLPE";
      const riserMaterial = (fd.riserCableMaterial as "copper" | "aluminum") ?? "copper";
      const riserAmbientTemp = fd.riserAmbientTemp ?? project.ambientTemp ?? 30;
      const riserGroupingCount = fd.riserGroupingCount ?? project.groupingCount ?? 1;
      const riserInstallMethod = fd.riserInstallMethod ?? undefined;
      const sizing = sizeCableAndBreaker(floorCurrent, riserIsThreePhase, {
        material: riserMaterial,
        insulation: riserInsulation,
        ambientTemp: riserAmbientTemp,
        groupingCount: riserGroupingCount,
        installMethod: riserInstallMethod,
        code,
        // Feed the floor's vector neutral current so an unbalanced floor keeps
        // the full-size neutral instead of the default S/2 reduction.
        neutralCurrent: floorBalance.neutralCurrent,
      });
      const manualRiserBreaker = fd.riserBreakerSize ? parseInt(fd.riserBreakerSize.replace(/[^\d.]/g, ''), 10) : null;
      const targetRiserBreaker = manualRiserBreaker && !isNaN(manualRiserBreaker) ? manualRiserBreaker : sizing.breakerSize;
      const riserCategory = targetRiserBreaker >= 630 ? "ACB" : "MCCB";
      const match = findBreaker(targetRiserBreaker, riserCategory, riserPoles, { manualRating: !!manualRiserBreaker });
      const actualBreakerSize = manualRiserBreaker && !isNaN(manualRiserBreaker)
        ? manualRiserBreaker
        : Math.max(targetRiserBreaker, match.ratedCurrent ?? 0);
      const finalSizing =
        actualBreakerSize > sizing.breakerSize
          ? sizeCableAndBreaker(actualBreakerSize, riserIsThreePhase, {
              material: riserMaterial,
              insulation: riserInsulation,
              ambientTemp: riserAmbientTemp,
              groupingCount: riserGroupingCount,
              installMethod: riserInstallMethod,
              code,
              neutralCurrent: floorBalance.neutralCurrent,
            })
          : sizing;
      const parsedRiserCable = parseCableSize(fd.riserCableSize);
      const effectiveRiserSize = parsedRiserCable?.size ?? finalSizing.cableSize;
      const cableInputForEval = fd.riserCableSize ?? finalSizing.formattedCableSize;
      const riserProtEval = evaluateCableProtection(cableInputForEval, actualBreakerSize, riserIsThreePhase, {
        material: riserMaterial,
        insulation: riserInsulation,
        ambientTemp: riserAmbientTemp,
        groupingCount: riserGroupingCount,
        installMethod: riserInstallMethod,
        code,
      });

      const isBreakerUpsized = actualBreakerSize > sizing.breakerSize;
      const upsizeReason = isBreakerUpsized
        ? `Sized to ${actualBreakerSize}A (exceeds minimal ${sizing.breakerSize}A rating): Upsized for SMDB sub-panel selectivity grading (IEC 60947-2 ≥1.6× downstream branch MCBs) and electronic trip unit frame sizing, with dial Ir tuned to protect the ${floorCurrent.toFixed(1)}A load.`
        : undefined;

      mdbFeeders.push({
        name: `F${fd.floorNumber} – SMDB`,
        type: "SMDB",
        category: riserCategory,
        current: floorCurrent,
        breakerSize: actualBreakerSize,
        baseBreakerSize: sizing.breakerSize,
        isBreakerUpsized,
        upsizeReason,
        cableSize: effectiveRiserSize,
        parallelRuns: riserProtEval.parallelRuns,
        formattedCableSize: riserProtEval.formattedCableSize,
        cableIz: riserProtEval.deratedAmpacity,
        isUnderProtected: riserProtEval.isUnderProtected,
        recommendedCableSize: riserProtEval.recommendedCableSizeMm2,
        recommendedCableSizeFormatted: riserProtEval.recommendedCableSizeFormatted,
        breakerModel:
          match.model ??
          `${match.manufacturer ?? ""} ${riserCategory} ${actualBreakerSize}`.trim(),
        manufacturer: match.manufacturer,
        familyName: match.familyName,
        fallback: match.fallback,
        fallbackType: match.fallbackType,
        genericSpec: match.genericSpec,
        breakingCapacityKa: match.breakingCapacity ?? null,
        isThreePhase: riserIsThreePhase, // physical riser is always 3-phase off the MDB bus
        powerFactor: project.powerFactor,
        demandKva: floorBalance.totalKva,
        demandKw: floorBalance.totalKw,
        floorDesignId: fd.id,
        // Per-phase balance fields for the MDB schedule columns (T6).
        phaseCurrent: floorBalance.phaseCurrent,
        phaseKva: floorBalance.phaseKva,
        phaseKw: floorBalance.phaseKw,
        neutralCurrent: floorBalance.neutralCurrent,
        unbalancePct: floorBalance.unbalancePct,
        imbalanced: floorBalance.imbalanced,
        neutralOversized: floorBalance.neutralOversized,
        internalImbalanceNotModeled: floorBalance.internalImbalanceNotModeled,
        assignedPhase: null,
      });
    } else {
      const phaseById = new Map(
        overallBalance.assignments.map((a) => [a.id, a.assignedPhase])
      );
      for (const item of fd.items) {
        const resolved = item.assignedPhase ?? phaseById.get(item.id) ?? null;
        mdbFeeders.push(
          feederFromItem(item, fd.floorNumber, findBreaker, project, resolved, fd.id, false)
        );
      }
    }
  }

  // Building mechanical loads (elevator, pumps, AC, fire pump) attached from the
  // load library. Compute their per-phase balance and size each feeder off the
  // max-loaded phase current (same as floor sub-panels). This makes a 1-phase
  // building load correctly single-pole and phase-load-aware.
  const buildingBalance = phaseBalance(building.buildingLoads ?? [], project);
  const blPhaseById = new Map(
    buildingBalance.assignments.map((a) => [a.id, a.assignedPhase])
  );
  for (const bl of building.buildingLoads ?? []) {
    const lib = bl.loadLibraryItem;
    if (!lib || lib.power <= 0 || bl.quantity <= 0) continue;
    const isThreePhase = lib.phase === 3;
    // The per-phase balance already computed current magnitudes by load; pull
    // this load's resolved current from the balance's assignment row.
    const assignment = buildingBalance.assignments.find((a) => a.id === bl.id);
    const current =
      assignment?.phaseCount === 3
        ? (lib.power * bl.quantity) /
          (Math.sqrt(3) * (lib.voltage / 1000) * lib.powerFactor)
        : (lib.power * bl.quantity) / ((lib.voltage / 1000) * lib.powerFactor);
    const resolved = bl.assignedPhase ?? blPhaseById.get(bl.id) ?? null;
    const f = feederFromBuildingLoad(
      lib.name,
      lib.category,
      current,
      isThreePhase,
      findBreaker,
      project,
      bl,
      resolved
    );
    if (f) mdbFeeders.push(f);
  }

  // -------------------------------------------------------------------------
  // Protection Tree Hierarchy & Terminal Short-Circuit Sizing
  // -------------------------------------------------------------------------

  // 1. Calculate transformer capacity and prospective secondary short-circuit current
  const totalDemandKva = overallBalance.totalKva;
  // Size on the worst-loaded winding, not the lumped total: a transformer
  // rated S kVA delivers S/3 per winding, so an unbalanced board is limited by
  // its heaviest phase. Mirrors the per-phase call in panel/page.tsx (TODO-2).
  const perPhaseKva: [number, number, number] = overallBalance.phaseKva;
  const transformerSizeKva =
    building.transformer ||
    project.transformerSize ||
    sizeTransformer(totalDemandKva, 1.2, perPhaseKva) ||
    500;

  const earthingSystem = building.earthingSystem || 'TN-S';
  const scResult = calculateShortCircuitCurrent({
    ratedPower: transformerSizeKva,
    voltagePrimary: 11000,
    voltageSecondary: project.voltage,
    impedancePercent: getTypicalImpedance(transformerSizeKva),
    earthingSystem,
  });
  const transformerIscKa = scResult.threePhaseIsc;

  // 2. Main Incomer Breaker Sizing
  // Size on the worst-loaded phase's actual current, not the lumped √3 average:
  // each incomer phase conductor carries its own phase current, and on an
  // unbalanced board that exceeds S_total/(√3·V). The transformer above sizes
  // on the worst winding and SMDB risers on maxPhaseCurrent — the incomer now
  // uses the same basis. The √3 term floors rounding/rounding-down edge cases.
  const mainIncomerCurrent = Math.max(
    overallBalance.maxPhaseCurrent,
    calculateThreePhaseCurrent(totalDemandKva, project.voltage)
  );
  const mainCableOptions = {
    material: (building.incomerCableMaterial as 'copper' | 'aluminum') ?? ('copper' as const),
    insulation: (building.incomerCableInsulation as 'PVC' | 'XLPE') ?? ('XLPE' as const),
    ambientTemp: building.incomerAmbientTemp ?? project.ambientTemp ?? 30,
    groupingCount: building.incomerGroupingCount ?? 1,
    installMethod: building.incomerInstallMethod ?? undefined,
    code,
    // Whole-building vector neutral current (imbalance-aware), so the MDB
    // incomer neutral is kept full-size when the board is unbalanced.
    neutralCurrent: overallBalance.neutralCurrent,
  };
  const mainSizing = sizeCableAndBreaker(mainIncomerCurrent, true, mainCableOptions);
  const mainCategory = mainSizing.breakerSize < 630 ? 'MCCB' : 'ACB';
  const mainMatch = findBreaker(mainSizing.breakerSize, mainCategory, 3, {
    requiredIcuKa: transformerIscKa,
  });
  const mainBreakerSize = Math.max(mainSizing.breakerSize, mainMatch.ratedCurrent ?? 0);
  const mainBreakerIn = Math.max(16, mainBreakerSize);
  const mainIr = Math.max(16, Math.min(mainBreakerIn, Math.max(mainIncomerCurrent, mainBreakerIn * 0.85)));

  // Re-size the incomer cable to the ACTUAL catalog breaker frame: the cable
  // ampacity must cover the breaker rating (Ib <= In <= Iz per IEC 60364-5-52),
  // and the catalog frame (mainBreakerIn) can exceed the load-based standard
  // breaker after the match. Mirrors the finalSizing pattern used for
  // item/riser/building-load feeders so an upsized incomer never ships with
  // In > Iz.
  const mainFinalSizing =
    mainBreakerIn > mainSizing.breakerSize
      ? sizeCableAndBreaker(mainBreakerIn, true, mainCableOptions)
      : mainSizing;

  const parsedIncomerCable = parseCableSize(building.incomerCableSize);
  const effectiveIncomerSize = parsedIncomerCable?.size ?? mainFinalSizing.cableSize;
  const effectiveIncomerRuns = parsedIncomerCable?.runs ?? mainFinalSizing.parallelRuns;
  const cableInputForEval = building.incomerCableSize ?? mainFinalSizing.formattedCableSize;
  const mainProtEval = evaluateCableProtection(cableInputForEval, mainBreakerIn, true, mainCableOptions);

  // Explicit Iz >= In guard for the incomer cable (IEC 60364-5-52). Sizing to
  // the breaker covers In by construction, but the largest-cable fallback in
  // sizeCableAndBreaker can return a cable below In when even 6 parallel runs
  // cannot reach the frame — surface that degenerate case instead of silently
  // shipping an unprotected main.
  const mainCableUnderProtected = mainProtEval.isUnderProtected;

  // A generic spec self-requires the fault level, so it counts as compliant.
  const mainIncomerIcuOk =
    mainMatch.breakingCapacity != null
      ? mainMatch.breakingCapacity >= transformerIscKa
      : mainMatch.fallbackType === 'GENERIC_SPEC';

  const mainIncomerSettings: BreakerCurveSettings = {
    inRating: mainBreakerIn,
    ir: mainIr,
    tr: 12,
    isd: mainBreakerIn * 4,
    tsd: 0.3,
    ii: mainBreakerIn * 10,
    category: mainBreakerIn >= 630 ? 'ACB' : 'MCCB',
    manufacturer: mainMatch.manufacturer ?? project.preferredManufacturer ?? 'ABB',
    model: mainMatch.model ?? `Main ${mainCategory} ${mainBreakerIn}`,
    // A generic engineering spec has no tested selectivity/cascading data —
    // gate the tested-manufacturer matrix on real catalog devices.
    isGeneric: mainMatch.fallbackType === 'GENERIC_SPEC',
  };

  // Verifies a feeder breaker's breaking capacity against the prospective fault
  // current at its location (Icu >= Isc per IEC 60947-2). When the selected
  // device has no recorded Icu or its Icu is below the fault level, retries the
  // catalog for a compliant device at the same rating; if none exists the
  // original device is kept and icuOk is set false so the UI can flag it.
  const categoryForFeeder = (f: PanelFeeder): "ACB" | "MCCB" | "MCB" =>
    f.category ??
    (f.breakerSize >= 630
      ? "ACB"
      : f.breakerSize > 63 ||
          ["SMDB", "SERVICE_PANEL", "PUMP_PANEL", "ELEVATOR_PANEL"].includes(f.type)
        ? "MCCB"
        : "MCB");

  const enforceFeederIcu = (f: PanelFeeder, faultKa: number): void => {
    f.faultCurrentKa = faultKa;
    if (f.breakingCapacityKa != null && f.breakingCapacityKa >= faultKa) {
      f.icuOk = true;
      return;
    }
    // A generic spec self-requires the fault level, so it counts as compliant
    // without needing a catalog Icu.
    if (f.fallbackType === 'GENERIC_SPEC') {
      f.icuOk = true;
      return;
    }
    // Missing or insufficient Icu: retry the catalog for a compliant device at
    // the same rating. When none exists the original device is kept and icuOk
    // is set false so the UI can flag it.
    const upgrade = findBreaker(
      f.breakerSize,
      categoryForFeeder(f),
      f.isThreePhase ? 3 : 1,
      { requiredIcuKa: faultKa, manufacturer: f.manufacturer ?? undefined }
    );
    if ((upgrade.breakingCapacity ?? 0) >= faultKa || upgrade.fallbackType === 'GENERIC_SPEC') {
      f.breakerModel = upgrade.model ?? f.breakerModel;
      f.manufacturer = upgrade.manufacturer;
      f.familyName = upgrade.familyName;
      f.fallback = upgrade.fallback;
      f.fallbackType = upgrade.fallbackType;
      f.genericSpec = upgrade.genericSpec;
      f.breakingCapacityKa = upgrade.breakingCapacity ?? upgrade.genericSpec?.requiredIcuKa ?? Math.ceil(faultKa);
      f.icuOk = true;
    } else {
      f.icuOk = false;
    }
  };

  // 3. Process MDB Feeders against Main Incomer.
  // Cable metadata resolves by ID (itemId / buildingLoadId), never by display
  // name — duplicate library names used to attach the wrong cable to a feeder.
  const buildingLoadById = new Map(
    (building.buildingLoads ?? []).map((bl) => [bl.id, bl])
  );
  const itemIndex = new Map<string, { it: (typeof building.floorDesigns)[number]["items"][number]; floorNumber: number }>();
  for (const fd of building.floorDesigns) {
    for (const it of fd.items) itemIndex.set(it.id, { it, floorNumber: fd.floorNumber });
  }

  for (const f of mdbFeeders) {
    f.parentFeederName = 'Main Incomer';

    // Cable length resolution
    let cableLength = 20;
    let cableInsulation: 'PVC' | 'XLPE' = 'XLPE';
    let cableMaterial: 'copper' | 'aluminum' = 'copper';

    if (f.type === 'SMDB') {
      const matchFloor = f.floorDesignId
        ? building.floorDesigns.find((fd) => fd.id === f.floorDesignId)
        : undefined;
      cableLength = getRiserCableLength(matchFloor, matchFloor?.floorNumber ?? 1);
      cableInsulation = (matchFloor?.riserCableInsulation as 'PVC' | 'XLPE') || 'XLPE';
      cableMaterial = (matchFloor?.riserCableMaterial as 'copper' | 'aluminum') || 'copper';
    } else {
      const matchBl = f.buildingLoadId ? buildingLoadById.get(f.buildingLoadId) : undefined;
      if (matchBl) {
        cableLength = getBuildingLoadCableLength(matchBl);
        cableInsulation = (matchBl.cableInsulation as 'PVC' | 'XLPE') || 'XLPE';
        cableMaterial = (matchBl.cableMaterial as 'copper' | 'aluminum') || 'copper';
      } else {
        const matchItem = f.itemId ? itemIndex.get(f.itemId) : undefined;
        if (matchItem) {
          cableLength = getItemCableLength(matchItem.it, matchItem.floorNumber);
          cableInsulation = (matchItem.it.cableInsulation as 'PVC' | 'XLPE') || 'XLPE';
          cableMaterial = (matchItem.it.cableMaterial as 'copper' | 'aluminum') || 'copper';
        }
      }
    }

    const terminalIscKa = calculateIscWithCable(transformerIscKa, cableLength, f.cableSize, project.voltage, cableMaterial === 'copper', !f.isThreePhase, cableInsulation, f.parallelRuns);
    enforceFeederIcu(f, terminalIscKa);

    const dsInRating = Math.max(6, f.breakerSize || 10);
    // Ir cannot exceed the frame rating In, and must not sit below the branch's
    // undiversified design current: a manual breaker smaller than the load must
    // not masquerade as a valid long-time setting.
    const designAmps = f.designCurrent ?? f.current;
    const dsIr = Math.max(6, Math.min(designAmps > 0 ? designAmps : dsInRating, dsInRating));

    const downstreamSettings: BreakerCurveSettings = {
      inRating: dsInRating,
      ir: dsIr,
      tr: 12,
      isd: f.isThreePhase ? dsInRating * 4 : undefined,
      tsd: f.isThreePhase ? 0.1 : undefined,
      // Instantaneous pickup aligned with the IEC 60898 C-curve upper band
      // (10×In) for both 1-phase and 3-phase branch MCBs.
      ii: dsInRating * 10,
      category: f.category ?? (f.type === 'SMDB' || f.type === 'SERVICE_PANEL' || f.type === 'PUMP_PANEL' || f.type === 'ELEVATOR_PANEL' ? 'MCCB' : 'MCB'),
      manufacturer: f.manufacturer ?? project.preferredManufacturer ?? 'ABB',
      model: f.breakerModel,
      isGeneric: f.fallbackType === 'GENERIC_SPEC',
    };

    const coord = verifyCoordination(
      mainIncomerSettings,
      downstreamSettings,
      terminalIscKa * 1000,
      {
        cableSizeMm2: f.cableSize,
        cableMaterial,
        cableInsulation,
        cableRuns: f.parallelRuns,
        manufacturerPair: {
          upstreamMfg: mainIncomerSettings.manufacturer ?? 'ABB',
          downstreamMfg: downstreamSettings.manufacturer ?? 'ABB',
        },
      }
    );

    f.selectivityStatus = coord.status;
    // Stored in kA (the field name carries the unit): coord.limitCurrent is Amperes.
    // Only PARTIAL carries a limit — a FULL verdict has a limit above the
    // fault level (it is reported in selectivityReason), and NONE has none,
    // so the data honors the PanelFeeder contract ("FULL/NONE carry null").
    f.selectivityLimitKa = coord.status === 'PARTIAL' && coord.limitCurrent
      ? parseFloat((coord.limitCurrent / 1000).toFixed(2))
      : null;
    f.cableDamageOk = coord.cableDamageOk;
    f.selectivityReason = coord.overlapDetails ?? (coord.status === 'FULL' ? 'Fully selective against Main Incomer' : 'Selectivity restricted');

    if (coord.status !== 'FULL') {
      const suggestions = suggestAlternativeBreaker(
        mainIncomerSettings,
        downstreamSettings,
        terminalIscKa * 1000,
        {
          downstreamLoadCurrent: f.current,
          cableSizeMm2: f.cableSize,
          parentFeederName: f.parentFeederName,
          preferredManufacturer: project.preferredManufacturer,
        }
      );
      f.alternativeSuggestions = suggestions;
      f.suggestedAlternative = suggestions[0]?.title ?? null;
    }
  }

  const smdbFloorNumbers = building.floorDesigns
    .filter((fd) => fd.hasFloorSubPanels)
    .map((fd) => fd.floorNumber);

  const smdbFeeders = (floorNumber: number): PanelFeeder[] => {
    const fd = building.floorDesigns.find(
      (f) => f.floorNumber === floorNumber
    );
    if (!fd) return [];

    const smdbRiserFeeder = mdbFeeders.find((f) => f.name === `F${floorNumber} – SMDB`);
    const smdbFaultIsc = smdbRiserFeeder?.faultCurrentKa ?? transformerIscKa;

    const riserInRating = Math.max(16, smdbRiserFeeder?.breakerSize ?? 160);
    const riserIr = Math.max(16, Math.min(
      riserInRating,
      Math.max(smdbRiserFeeder?.current ?? 0, riserInRating * 0.85)
    ));

    const smdbRiserSettings: BreakerCurveSettings = {
      inRating: riserInRating,
      ir: riserIr,
      tr: 12,
      isd: riserInRating * 4,
      tsd: 0.1,
      ii: riserInRating * 10,
      category: 'MCCB',
      manufacturer: smdbRiserFeeder?.manufacturer ?? project.preferredManufacturer ?? 'ABB',
      model: smdbRiserFeeder?.breakerModel,
      isGeneric: smdbRiserFeeder?.fallbackType === 'GENERIC_SPEC',
    };

    // Resolve each item's phase from the floor balance so the SMDB outgoing
    // feeders reflect the real board distribution.
    const balance = phaseBalance(fd.items, project);
    const phaseById = new Map(
      balance.assignments.map((a) => [a.id, a.assignedPhase])
    );
    return fd.items.map((item) => {
      const resolved = item.assignedPhase ?? phaseById.get(item.id) ?? null;
      const feeder = feederFromItem(item, floorNumber, findBreaker, project, resolved, fd.id, true);

      feeder.parentFeederName = `F${floorNumber} – SMDB`;

      const branchLength = getItemCableLength(item, floorNumber);
      const branchInsulation = (item.cableInsulation as 'PVC' | 'XLPE') || 'XLPE';
      const branchMaterial = (item.cableMaterial as 'copper' | 'aluminum') || 'copper';
      const branchFaultIsc = calculateIscWithCable(smdbFaultIsc, branchLength, feeder.cableSize, project.voltage, branchMaterial === 'copper', !feeder.isThreePhase, branchInsulation, feeder.parallelRuns);
      enforceFeederIcu(feeder, branchFaultIsc);

      const branchInRating = Math.max(6, feeder.breakerSize || 10);
      const branchIr = Math.max(6, Math.min(
        ((feeder.designCurrent ?? feeder.current) > 0 ? (feeder.designCurrent ?? feeder.current) : branchInRating),
        branchInRating
      ));

      const branchSettings: BreakerCurveSettings = {
        inRating: branchInRating,
        ir: branchIr,
        tr: 12,
        isd: feeder.isThreePhase ? branchInRating * 4 : undefined,
        tsd: feeder.isThreePhase ? 0.05 : undefined,
        // Instantaneous pickup aligned with the IEC 60898 C-curve upper band
        // (10×In) for both 1-phase and 3-phase branch MCBs.
        ii: branchInRating * 10,
        category: feeder.category ?? (feeder.type === 'PUMP_PANEL' || feeder.type === 'ELEVATOR_PANEL' || feeder.breakerSize > 63 ? 'MCCB' : 'MCB'),
        manufacturer: feeder.manufacturer ?? project.preferredManufacturer ?? 'ABB',
        model: feeder.breakerModel,
        isGeneric: feeder.fallbackType === 'GENERIC_SPEC',
      };

      const coord = verifyCoordination(
        smdbRiserSettings,
        branchSettings,
        branchFaultIsc * 1000,
        {
          cableSizeMm2: feeder.cableSize,
          cableMaterial: branchMaterial,
          cableInsulation: branchInsulation,
          cableRuns: feeder.parallelRuns,
          manufacturerPair: {
            upstreamMfg: smdbRiserSettings.manufacturer ?? 'ABB',
            downstreamMfg: branchSettings.manufacturer ?? 'ABB',
          },
        }
      );

      feeder.selectivityStatus = coord.status;
      // Stored in kA (the field name carries the unit): coord.limitCurrent is Amperes.
      // Only PARTIAL carries a limit (FULL/NONE emit null, per the contract).
      feeder.selectivityLimitKa = coord.status === 'PARTIAL' && coord.limitCurrent
        ? parseFloat((coord.limitCurrent / 1000).toFixed(2))
        : null;
      feeder.cableDamageOk = coord.cableDamageOk;
      feeder.selectivityReason = coord.overlapDetails ?? (coord.status === 'FULL' ? `Fully selective against SMDB F${floorNumber}` : 'Selectivity restricted');

      if (coord.status !== 'FULL') {
        const suggestions = suggestAlternativeBreaker(
          smdbRiserSettings,
          branchSettings,
          branchFaultIsc * 1000,
          {
            downstreamLoadCurrent: feeder.current,
            cableSizeMm2: feeder.cableSize,
            parentFeederName: feeder.parentFeederName,
            preferredManufacturer: project.preferredManufacturer,
          }
        );
        feeder.alternativeSuggestions = suggestions;
        feeder.suggestedAlternative = suggestions[0]?.title ?? null;
      }

      return feeder;
    });
  };

  return {
    mdbFeeders,
    smdbFeeders,
    smdbFloorNumbers,
    mainIncomerSettings,
    mainIncomerIcuOk,
    mainCableSize: effectiveIncomerSize,
    mainParallelRuns: effectiveIncomerRuns,
    mainCableIz: mainProtEval.deratedAmpacity,
    mainCableUnderProtected,
    mainBreakerIn,
    mainIncomerCurrent,
    mainNeutralCurrent: overallBalance.neutralCurrent,
    mainBreakingCapacityKa: mainMatch.breakingCapacity ?? null,
    transformerIscKa,
    transformerSizeKva,
  };
}
