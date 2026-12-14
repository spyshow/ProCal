'use client';
/* eslint-disable react-hooks/set-state-in-effect, @typescript-eslint/no-explicit-any */

import { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { useProject } from '@/context/ProjectContext';
import { usePathname, useRouter } from 'next/navigation';
import { recalculateCable } from '@/lib/sld/cable-editor';
import { cablePatchUrl, upsizeBody, fieldEditBody } from '@/lib/sld/cablePersist';
import {
  parseCableSize,
  formatCableSize,
  getItemCableLength,
  getBuildingLoadCableLength,
  getRiserCableLength,
  systemVoltageBase,
} from '@/lib/calculations/cables';
import { calculateThreePhaseCurrent } from '@/lib/calculations/loads';
import { codeOf } from '@/lib/calculations/codes';
import { isThreePhaseForItem, computeFeeders, createFindBreaker } from '@/lib/calculations/feeders';
import { phaseBalance } from '@/lib/calculations/phaseBalance';
import {
  CableDefaultsDrawer,
  CableSummaryCards,
  CableUnsavedDialog,
} from '@/components/cable-schedule/CableSchedulePanels';
import { CableScheduleRow } from '@/components/cable-schedule/CableScheduleRow';
import {
  type CableEntry,
  resolveVdLimits,
  isLightingItem,
} from '@/components/cable-schedule/cable-schedule-types';
import { useTranslation } from '@/i18n';
import { PageSkeleton } from '@/components/ui/skeleton';
import { Cable, RefreshCw, AlertTriangle, SlidersHorizontal, Save, HelpCircle } from 'lucide-react';
import type { Project } from '@/types';
import WorkflowStepper from '@/components/layout/WorkflowStepper';
import { AccessRestricted } from '@/components/AccessRestricted';
import { ReadOnlyBanner } from '@/components/ReadOnlyBanner';
import { QAReviewDrawer } from '@/components/QAReviewDrawer';


function readStorage(key: string): string | null {
  try {
    if (
      typeof window !== 'undefined' &&
      typeof localStorage !== 'undefined' &&
      typeof localStorage.getItem === 'function'
    ) {
      return localStorage.getItem(key);
    }
  } catch {
    // ignore storage errors in restricted contexts
  }
  return null;
}

export default function CableSchedulePage() {
  const { selectedProjectId, selectedProject, loading: contextLoading, refreshProject, mutateProject, canView, canEdit } = useProject();
  const { t } = useTranslation();
  const pathname = usePathname();
  const router = useRouter();
  const [project, setProject] = useState<Project | null>(selectedProject);
  const [loading, setLoading] = useState(!selectedProject);
  const [cables, setCables] = useState<CableEntry[]>([]);
  const cablesRef = useRef<CableEntry[]>([]);
  cablesRef.current = cables;
  const [selectedBuilding, setSelectedBuilding] = useState<string | null>(() => selectedProject?.buildings?.[0]?.id ?? null);
  const lastProjectIdRef = useRef<string | null>(selectedProject?.id ?? null);
  const [showSettings, setShowSettings] = useState(false);
  const [saving, setSaving] = useState(false);
  const [applyingDefaults, setApplyingDefaults] = useState(false);
  const [defaultMaxCableSize, setDefaultMaxCableSize] = useState<number>(() => {
    const saved = readStorage('procal-default-max-cable-size');
    return saved ? parseInt(saved, 10) || 300 : 300;
  });
  const [defaultMethod, setDefaultMethod] = useState<string>(() => readStorage('procal-default-method') || 'C');
  const [defaultInsulation, setDefaultInsulation] = useState<'PVC' | 'XLPE'>(
    () => (readStorage('procal-default-insulation') as 'PVC' | 'XLPE') || 'XLPE'
  );
  const [defaultMaterial, setDefaultMaterial] = useState<'copper' | 'aluminum'>(
    () => (readStorage('procal-default-material') as 'copper' | 'aluminum') || 'copper'
  );
  const [defaultAmbientTemp, setDefaultAmbientTemp] = useState<number>(() => {
    const saved = readStorage('procal-default-ambient-temp');
    return saved ? parseFloat(saved) || 30 : 30;
  });
  const [defaultGroupingCount, setDefaultGroupingCount] = useState<number>(() => {
    const saved = readStorage('procal-default-grouping-count');
    return saved ? parseInt(saved, 10) || 1 : 1;
  });
  const [showNavDialog, setShowNavDialog] = useState(false);
  const pendingNavigation = useRef<string | null>(null);

  // Derive unsaved changes from cables state
  const hasUnsavedChanges = cables.some(c => c.changed);

  // Warn before leaving with unsaved changes
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges]);

  // Intercept sidebar/navigation clicks
  useEffect(() => {
    if (!hasUnsavedChanges) return;

    const handleClick = (e: MouseEvent) => {
      const target = (e.target as HTMLElement).closest('a[href]');
      if (!target) return;
      const href = target.getAttribute('href');
      if (href && href !== pathname && !href.startsWith('#')) {
        e.preventDefault();
        e.stopPropagation();
        pendingNavigation.current = href;
        setShowNavDialog(true);
      }
    };

    document.addEventListener('click', handleClick, true);
    return () => document.removeEventListener('click', handleClick, true);
  }, [hasUnsavedChanges, pathname]);

  // Sync with context project to avoid duplicate network calls; default to first building on project load/switch
  useEffect(() => {
    if (selectedProject && selectedProject.id === selectedProjectId) {
      setProject(selectedProject);
      const isNewProject = lastProjectIdRef.current !== selectedProject.id;
      lastProjectIdRef.current = selectedProject.id;
      if (isNewProject) {
        setSelectedBuilding(selectedProject.buildings?.[0]?.id ?? null);
      } else if (selectedBuilding && !selectedProject.buildings.some(b => b.id === selectedBuilding)) {
        setSelectedBuilding(selectedProject.buildings?.[0]?.id ?? null);
      }
      setLoading(false);
    }
  }, [selectedProject, selectedProjectId, selectedBuilding]);

  const loadProject = useCallback(async () => {
    if (!selectedProjectId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      await refreshProject();
      // The context now holds the fresh project; the sync effect above copies
      // it (and validates the selected building) into local state.
    } catch (err) { console.error(err); } finally { setLoading(false); }
  }, [selectedProjectId, refreshProject]);

  useEffect(() => {
    if (!selectedProject || selectedProject.id !== selectedProjectId) {
      loadProject();
    }
  }, [loadProject, selectedProject, selectedProjectId]);

  useEffect(() => {
    if (!project) return;

    const limits = resolveVdLimits(project);

    // Build cable schedule from project data with pre-calculated VD
    const cableList: CableEntry[] = [];
    const findBreaker = createFindBreaker([], {}, project.preferredManufacturer);
    for (const bldg of project.buildings) {
      if (selectedBuilding && bldg.id !== selectedBuilding) continue;

      const feedersData = computeFeeders(bldg as any, project as any, findBreaker);

      // 0. MDB Main Incomer Cable (Transformer to Main Switchboard)
      const allBldgItems = [
        ...bldg.floorDesigns.flatMap((fd) => fd.items),
        ...(bldg.buildingLoads || []),
      ];
      const bldgBalance = phaseBalance(allBldgItems as any, project as any);
      const totalDemandKva = bldgBalance.totalKva;
      const incomerCurrent = Math.max(
        bldgBalance.maxPhaseCurrent,
        calculateThreePhaseCurrent(totalDemandKva, project.voltage)
      );

      if (incomerCurrent > 0) {
        const parsedIncomer = parseCableSize(bldg.incomerCableSize);
        const cableSizeNum = parsedIncomer?.size ?? feedersData.mainCableSize;
        const runs = parsedIncomer?.runs ?? feedersData.mainParallelRuns;
        const formattedSize = parsedIncomer?.formatted ?? (runs > 1 ? `${runs} \u00d7 ${cableSizeNum} mm\u00b2` : `${cableSizeNum} mm\u00b2`);
        const length = bldg.incomerCableLength ?? 15;
        const method = bldg.incomerInstallMethod || defaultMethod;
        const insulation = (bldg.incomerCableInsulation as 'PVC' | 'XLPE') || defaultInsulation;
        const material = (bldg.incomerCableMaterial as 'copper' | 'aluminum') || defaultMaterial;
        const ambientTemp = bldg.incomerAmbientTemp ?? project.ambientTemp ?? defaultAmbientTemp;
        const groupingCount = bldg.incomerGroupingCount ?? 1;

        const result = recalculateCable({
          current: incomerCurrent,
          isThreePhase: true,
          lengthMeters: length,
          existingCableSize: cableSizeNum,
          existingRuns: runs,
          assignedBreakerSize: feedersData.mainBreakerIn,
          powerFactor: project.powerFactor || 0.85,
          systemVoltage: systemVoltageBase(project.voltage || 400, true),
          maxVoltageDropPercent: limits.power,
          method,
          insulation,
          material,
          ambientTemp,
          groupingCount,
          maxCableSize: defaultMaxCableSize,
          code: codeOf(project?.calculationStandard),
        });

        cableList.push({
          id: `incomer-${bldg.id}`,
          name: `MDB Main Incomer`,
          cableName: `W_MDB`,
          building: bldg.name,
          floor: 0,
          length,
          cableSize: cableSizeNum,
          parallelRuns: runs,
          formattedSize,
          current: incomerCurrent,
          isThreePhase: true,
          assignedPhase: null,
          phaseCurrent: [incomerCurrent, incomerCurrent, incomerCurrent],
          neutralCurrent: bldgBalance.neutralCurrent,
          unbalancePct: bldgBalance.unbalancePct,
          imbalanced: bldgBalance.imbalanced,
          newCableSize: result.cableSize,
          newParallelRuns: result.parallelRuns,
          newFormattedSize: result.formattedCableSize,
          newVD: result.voltageDropPercent,
          changed: result.changed,
          method,
          insulation,
          material,
          ambientTemp,
          groupingCount,
          ampacity: result.ampacity,
          singleAmpacity: result.singleAmpacity,
          isOverloaded: result.isOverloaded,
          breakerSize: feedersData.mainBreakerIn ?? result.breakerSize,
          kind: 'incomer',
          isLighting: false,
          vdLimit: limits.power,
          installedVd: result.installedVoltageDropPercent,
          vdFail: result.installedVoltageDropPercent > limits.power,
        });
      }

      for (const fd of bldg.floorDesigns) {
        const balance = phaseBalance(fd.items as any, project as any);
        const phaseById = new Map(balance.assignments.map((a) => [a.id, a.assignedPhase]));
        fd.items.forEach((item, idx) => {
          const letter = String.fromCharCode(97 + idx);
          const loadTag = `F${fd.floorNumber}-${letter.toUpperCase()}`;
          const cableTag = `Wf${fd.floorNumber}${letter}`;
          const matchingFeeder = fd.hasFloorSubPanels
            ? feedersData.smdbFeeders(fd.floorNumber).find((f) => f.itemId === item.id)
            : feedersData.mdbFeeders.find((f) => f.itemId === item.id);
          const parsed = parseCableSize(item.cableSize);
          const cableSizeNum = parsed?.size ?? matchingFeeder?.cableSize ?? 4;
          const runs = parsed?.runs ?? matchingFeeder?.parallelRuns ?? 1;
          const formattedSize = parsed?.formatted ?? (runs > 1 ? `${runs} \u00d7 ${cableSizeNum} mm\u00b2` : `${cableSizeNum} mm\u00b2`);
          const isThreePhase = isThreePhaseForItem(item);
          const length = getItemCableLength(item, fd.floorNumber);
          const method = (item as any).installMethod || defaultMethod;
          const insulation = (item as any).cableInsulation || defaultInsulation;
          const material = (item as any).cableMaterial || defaultMaterial;
          const ambientTemp = (item as any).ambientTemp ?? project.ambientTemp ?? defaultAmbientTemp;
          const groupingCount = (item as any).groupingCount ?? project.groupingCount ?? defaultGroupingCount;
          const rawPhase = (item as any).assignedPhase ?? null;
          const resolvedPhase = rawPhase ?? phaseById.get(item.id) ?? 1;
          const phaseCurrent: [number, number, number] = isThreePhase
            ? [item.calculatedCurrent, item.calculatedCurrent, item.calculatedCurrent]
            : [0, 0, 0];
          if (!isThreePhase && resolvedPhase >= 1 && resolvedPhase <= 3) {
            phaseCurrent[resolvedPhase - 1] = item.calculatedCurrent;
          }

          const result = recalculateCable({
            current: item.calculatedCurrent,
            isThreePhase,
            lengthMeters: length,
            existingCableSize: cableSizeNum,
            existingRuns: runs,
            assignedBreakerSize: matchingFeeder?.breakerSize,
            powerFactor: project.powerFactor || 0.85,
            systemVoltage: systemVoltageBase(project.voltage || 400, isThreePhase),
            maxVoltageDropPercent: isLightingItem(item.type, item.name, item.loadLibraryItem?.category)
              ? limits.lighting
              : limits.power,
            method,
            insulation,
            material,
            ambientTemp,
            groupingCount,
            maxCableSize: defaultMaxCableSize,
            code: codeOf(project?.calculationStandard),
          });

          const vdLimit = isLightingItem(item.type, item.name, item.loadLibraryItem?.category)
            ? limits.lighting
            : limits.power;

          cableList.push({
            id: item.id || `${fd.floorNumber}-${item.name}`,
            name: loadTag,
            cableName: cableTag,
            building: bldg.name,
            floor: fd.floorNumber,
            length,
            cableSize: cableSizeNum,
            parallelRuns: runs,
            formattedSize,
            current: item.calculatedCurrent,
            isThreePhase,
            assignedPhase: resolvedPhase,
            phaseCurrent,
            neutralCurrent: isThreePhase ? 0 : item.calculatedCurrent,
            unbalancePct: isThreePhase ? 0 : 100,
            imbalanced: false,
            newCableSize: result.cableSize,
            newParallelRuns: result.parallelRuns,
            newFormattedSize: result.formattedCableSize,
            newVD: result.voltageDropPercent,
            changed: result.changed,
            method,
            insulation,
            material,
            ambientTemp,
            groupingCount,
            ampacity: result.ampacity,
            singleAmpacity: result.singleAmpacity,
            isOverloaded: result.isOverloaded,
            breakerSize: matchingFeeder?.breakerSize ?? result.breakerSize,
            kind: 'floor',
            isLighting: isLightingItem(item.type, item.name, item.loadLibraryItem?.category),
            vdLimit,
            installedVd: result.installedVoltageDropPercent,
            vdFail: result.installedVoltageDropPercent > vdLimit,
          });
        });
      }

      // Building loads (elevator, pumps, AC, fire pump) — attached from the load library.
      const blBalance = phaseBalance((bldg.buildingLoads || []) as any, project as any);
      const blPhaseById = new Map(blBalance.assignments.map((a) => [a.id, a.assignedPhase]));
      (bldg.buildingLoads || []).forEach((bl, idx) => {
        const lib = bl.loadLibraryItem;
        if (!lib) return; // orphaned (library item deleted) — skip
        const matchingFeeder = feedersData.mdbFeeders.find((f) => f.buildingLoadId === bl.id);
        const letter = String.fromCharCode(97 + idx);
        const loadTag = `BL-${letter.toUpperCase()} ${lib.name}`;
        const cableTag = `Wbl${letter}`;
        const parsed = parseCableSize(bl.cableSize);
        const cableSizeNum = parsed?.size ?? matchingFeeder?.cableSize ?? 4;
        const runs = parsed?.runs ?? matchingFeeder?.parallelRuns ?? 1;
        const formattedSize = parsed?.formatted ?? (runs > 1 ? `${runs} \u00d7 ${cableSizeNum} mm\u00b2` : `${cableSizeNum} mm\u00b2`);
        const isThreePhase = lib.phase === 3;
        const totalKw = lib.power * bl.quantity;
        const current = isThreePhase
          ? totalKw / (Math.sqrt(3) * (lib.voltage / 1000) * lib.powerFactor)
          : totalKw / ((lib.voltage / 1000) * lib.powerFactor);
        const categoryUpper = (lib.category || '').toUpperCase();
        const nameUpper = (lib.name || '').toUpperCase();
        const isMotor =
          ['PUMP', 'MOTOR', 'ELEVATOR'].some((k) =>
            categoryUpper.includes(k) || nameUpper.includes(k)
          ) ||
          (lib.startingCurrent != null && lib.startingCurrent > 2 * current);
        const designCurrent = isMotor ? current * 1.25 : current;

        const length = getBuildingLoadCableLength(bl);
        const method = bl.installMethod || defaultMethod;
        const insulation = (bl.cableInsulation as 'PVC' | 'XLPE') || defaultInsulation;
        const material = (bl.cableMaterial as 'copper' | 'aluminum') || defaultMaterial;
        const ambientTemp = bl.ambientTemp ?? project.ambientTemp ?? defaultAmbientTemp;
        const groupingCount = bl.groupingCount ?? project.groupingCount ?? defaultGroupingCount;
        const rawPhase = (bl as any).assignedPhase ?? null;
        const resolvedPhase = rawPhase ?? blPhaseById.get(bl.id) ?? 1;
        const phaseCurrent: [number, number, number] = isThreePhase
          ? [current, current, current]
          : [0, 0, 0];
        if (!isThreePhase && resolvedPhase >= 1 && resolvedPhase <= 3) {
          phaseCurrent[resolvedPhase - 1] = current;
        }

        const result = recalculateCable({
          current: designCurrent,
          isThreePhase,
          lengthMeters: length,
          existingCableSize: cableSizeNum,
          existingRuns: runs,
          assignedBreakerSize: matchingFeeder?.breakerSize,
          powerFactor: project.powerFactor || 0.85,
          systemVoltage: systemVoltageBase(project.voltage || 400, isThreePhase),
          maxVoltageDropPercent: isLightingItem(null, lib.name, lib.category) ? limits.lighting : limits.power,
          method,
          insulation,
          material,
          ambientTemp,
          groupingCount,
          maxCableSize: defaultMaxCableSize,
          code: codeOf(project?.calculationStandard),
        });

        const vdLimit = isLightingItem(null, lib.name, lib.category) ? limits.lighting : limits.power;

        cableList.push({
          id: bl.id,
          name: loadTag,
          cableName: cableTag,
          building: bldg.name,
          floor: 0,
          length,
          cableSize: cableSizeNum,
          parallelRuns: runs,
          formattedSize,
          current,
          isThreePhase,
          assignedPhase: resolvedPhase,
          phaseCurrent,
          neutralCurrent: isThreePhase ? 0 : current,
          unbalancePct: isThreePhase ? 0 : 100,
          imbalanced: false,
          newCableSize: result.cableSize,
          newParallelRuns: result.parallelRuns,
          newFormattedSize: result.formattedCableSize,
          newVD: result.voltageDropPercent,
          changed: result.changed,
          method,
          insulation,
          material,
          ambientTemp,
          groupingCount,
          ampacity: result.ampacity,
          singleAmpacity: result.singleAmpacity,
          isOverloaded: result.isOverloaded,
          breakerSize: matchingFeeder?.breakerSize ?? result.breakerSize,
          kind: 'building',
          isLighting: isLightingItem(null, lib.name, lib.category),
          vdLimit,
          installedVd: result.installedVoltageDropPercent,
          vdFail: result.installedVoltageDropPercent > vdLimit,
        });
      });

      // SDBs (Sub-Distribution Boards) for floors with hasFloorSubPanels=true
      for (const fd of bldg.floorDesigns) {
        if (!fd.hasFloorSubPanels) continue;
        const matchingFeeder = feedersData.mdbFeeders.find(
          (f) => f.floorDesignId === fd.id && f.type === 'SMDB'
        );
        // Riser current = worst-case per-phase current from the same imbalance-
        // aware balance used by the panel/riser pages (NOT the lumped √3
        // average, which under-sizes when phases are unevenly loaded).
        const floorBalance = phaseBalance((fd.items || []) as any, project as any);
        const floorCurrent = floorBalance.maxPhaseCurrent;
        const parsed = parseCableSize(fd.riserCableSize);
        const cableSizeNum = parsed?.size ?? matchingFeeder?.cableSize ?? 120;
        const runs = parsed?.runs ?? matchingFeeder?.parallelRuns ?? 1;
        const formattedSize = parsed?.formatted ?? (runs > 1 ? `${runs} \u00d7 ${cableSizeNum} mm\u00b2` : `${cableSizeNum} mm\u00b2`);
        const length = getRiserCableLength(fd);
        const sdbMethod = fd.riserInstallMethod || defaultMethod;
        const sdbInsulation = (fd.riserCableInsulation as 'PVC' | 'XLPE') || defaultInsulation;
        const sdbMaterial = (fd.riserCableMaterial as 'copper' | 'aluminum') || defaultMaterial;
        const ambientTemp = fd.riserAmbientTemp ?? project.ambientTemp ?? defaultAmbientTemp;
        const groupingCount = fd.riserGroupingCount ?? project.groupingCount ?? defaultGroupingCount;

        const result = recalculateCable({
          current: floorCurrent,
          isThreePhase: true,
          lengthMeters: length,
          existingCableSize: cableSizeNum,
          existingRuns: runs,
          assignedBreakerSize: matchingFeeder?.breakerSize,
          powerFactor: project.powerFactor || 0.85,
          // Riser feeds the SDB — always a 3-phase circuit.
          systemVoltage: systemVoltageBase(project.voltage || 400, true),
          maxVoltageDropPercent: limits.power,
          method: sdbMethod,
          insulation: sdbInsulation,
          material: sdbMaterial,
          ambientTemp,
          groupingCount,
          maxCableSize: defaultMaxCableSize,
          code: codeOf(project?.calculationStandard),
        });

        cableList.push({
          id: `sdb-${fd.id}`,
          name: `SDB-${fd.floorNumber}`,
          cableName: `Wsdb${fd.floorNumber}`,
          building: bldg.name,
          floor: fd.floorNumber,
          length,
          cableSize: cableSizeNum,
          parallelRuns: runs,
          formattedSize,
          current: floorCurrent,
          isThreePhase: true,
          assignedPhase: null,
          phaseCurrent: floorBalance.phaseCurrent,
          neutralCurrent: floorBalance.neutralCurrent,
          unbalancePct: floorBalance.unbalancePct,
          imbalanced: floorBalance.imbalanced,
          newCableSize: result.cableSize,
          newParallelRuns: result.parallelRuns,
          newFormattedSize: result.formattedCableSize,
          newVD: result.voltageDropPercent,
          changed: result.changed,
          method: sdbMethod,
          insulation: sdbInsulation,
          material: sdbMaterial,
          ambientTemp,
          groupingCount,
          ampacity: result.ampacity,
          singleAmpacity: result.singleAmpacity,
          isOverloaded: result.isOverloaded,
          breakerSize: matchingFeeder?.breakerSize ?? result.breakerSize,
          kind: 'sdb',
          isLighting: false,
          vdLimit: limits.power,
          installedVd: result.installedVoltageDropPercent,
          vdFail: result.installedVoltageDropPercent > limits.power,
        });
      }
    }
    setCables(cableList);
  }, [project, selectedBuilding, defaultAmbientTemp, defaultGroupingCount, defaultInsulation, defaultMaterial, defaultMethod, defaultMaxCableSize]);

  const updateCableField = useCallback((id: string, field: string, value: any) => {
    const c = cablesRef.current.find((item) => item.id === id);
    if (!c) return;

    // Guard against redundant triggers (e.g. unchanged value)
    const currentValue = c[field as keyof CableEntry];
    if (currentValue === value) return;
    if (field === 'length' && Number(currentValue) === Number(value)) return;

    const limits = resolveVdLimits(project);

    const newLength = field === 'length' ? value : c.length;
    const newMethod = field === 'method' ? value : c.method;
    const newInsulation = field === 'insulation' ? value : c.insulation;
    const newMaterial = field === 'material' ? value : c.material;
    const newAmbientTemp = field === 'ambientTemp' ? value : c.ambientTemp;
    const newGroupingCount = field === 'groupingCount' ? value : c.groupingCount;
    const targetRuns = field === 'runs' ? parseInt(value, 10) || 1 : undefined;

    const result = recalculateCable({
      current: c.current,
      isThreePhase: c.isThreePhase,
      lengthMeters: newLength,
      existingCableSize: c.cableSize,
      existingRuns: targetRuns ?? c.parallelRuns,
      assignedBreakerSize: c.breakerSize,
      powerFactor: project?.powerFactor || 0.85,
      systemVoltage: systemVoltageBase(project?.voltage || 400, c.isThreePhase),
      maxVoltageDropPercent: c.vdLimit ?? limits.power,
      method: newMethod,
      insulation: newInsulation,
      material: newMaterial,
      ambientTemp: newAmbientTemp,
      groupingCount: newGroupingCount,
      maxCableSize: defaultMaxCableSize,
      code: codeOf(project?.calculationStandard),
      targetRuns,
    });

    // 1. Pure UI update for cables table
    setCables((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        if (field === 'runs') {
          return {
            ...item,
            cableSize: result.cableSize,
            parallelRuns: result.parallelRuns,
            formattedSize: result.formattedCableSize,
            length: newLength,
            method: newMethod,
            insulation: newInsulation,
            material: newMaterial,
            ambientTemp: newAmbientTemp,
            groupingCount: newGroupingCount,
            newCableSize: result.cableSize,
            newParallelRuns: result.parallelRuns,
            newFormattedSize: result.formattedCableSize,
            newVD: result.voltageDropPercent,
            changed: false,
            ampacity: result.ampacity,
            singleAmpacity: result.singleAmpacity,
            isOverloaded: result.isOverloaded,
            breakerSize: result.breakerSize,
            installedVd: result.installedVoltageDropPercent,
            vdFail: result.installedVoltageDropPercent > (item.vdLimit ?? limits.power),
          };
        }
        return {
          ...item,
          length: newLength,
          method: newMethod,
          insulation: newInsulation,
          material: newMaterial,
          ambientTemp: newAmbientTemp,
          groupingCount: newGroupingCount,
          newCableSize: result.cableSize,
          newParallelRuns: result.parallelRuns,
          newFormattedSize: result.formattedCableSize,
          newVD: result.voltageDropPercent,
          changed: result.changed,
          ampacity: result.ampacity,
          singleAmpacity: result.singleAmpacity,
          isOverloaded: result.isOverloaded,
          breakerSize: result.breakerSize,
          installedVd: result.installedVoltageDropPercent,
          vdFail: result.installedVoltageDropPercent > (item.vdLimit ?? limits.power),
        };
      })
    );

    // 2. Persist to database OUTSIDE setCables — exactly once
    if (field === 'runs') {
      const url = cablePatchUrl(c.kind, id);
      const targetSizeToSave = result.formattedCableSize;
      fetch(url, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...upsizeBody(targetSizeToSave, c.kind),
          cableName: c.cableName,
        }),
        keepalive: true,
      }).catch((err) => console.error('Failed to save runs:', err));
    } else {
      fetch(cablePatchUrl(c.kind, id), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...fieldEditBody(c.kind, field as any, value),
          cableName: c.cableName,
        }),
        keepalive: true,
      }).catch((err) => console.error('Failed to save:', err));
    }

    // 3. Optimistically update global ProjectContext OUTSIDE setCables
    mutateProject((prev) => {
      if (!prev) return prev;
      const next = structuredClone(prev);
      if (c.kind === 'incomer') {
        const bldgId = id.replace(/^incomer-/, '');
        const b = next.buildings?.find((b: any) => b.id === bldgId);
        if (b) {
          if (field === 'runs') b.incomerCableSize = result.formattedCableSize;
          if (field === 'length') b.incomerCableLength = newLength;
          if (field === 'method') b.incomerInstallMethod = newMethod;
          if (field === 'insulation') b.incomerCableInsulation = newInsulation;
          if (field === 'material') b.incomerCableMaterial = newMaterial;
          if (field === 'ambientTemp') b.incomerAmbientTemp = newAmbientTemp;
          if (field === 'groupingCount') b.incomerGroupingCount = newGroupingCount;
        }
      } else if (c.kind === 'sdb') {
        const floorId = id.replace(/^sdb-/, '');
        for (const b of next.buildings || []) {
          const f = b.floorDesigns?.find((f: any) => f.id === floorId);
          if (f) {
            if (field === 'runs') f.riserCableSize = result.formattedCableSize;
            if (field === 'length') f.riserCableLength = newLength;
            if (field === 'method') f.riserInstallMethod = newMethod;
            if (field === 'insulation') f.riserCableInsulation = newInsulation;
            if (field === 'material') f.riserCableMaterial = newMaterial;
            if (field === 'ambientTemp') f.riserAmbientTemp = newAmbientTemp;
            if (field === 'groupingCount') f.riserGroupingCount = newGroupingCount;
          }
        }
      } else if (c.kind === 'building') {
        for (const b of next.buildings || []) {
          const bl = (b.buildingLoads || []).find((bl: any) => bl.id === id);
          if (bl) {
            if (field === 'runs') bl.cableSize = result.formattedCableSize;
            if (field === 'length') bl.cableLength = newLength;
            if (field === 'method') bl.installMethod = newMethod;
            if (field === 'insulation') bl.cableInsulation = newInsulation;
            if (field === 'material') bl.cableMaterial = newMaterial;
            if (field === 'ambientTemp') bl.ambientTemp = newAmbientTemp;
            if (field === 'groupingCount') bl.groupingCount = newGroupingCount;
          }
        }
      } else if (c.kind === 'floor') {
        for (const b of next.buildings || []) {
          for (const f of b.floorDesigns || []) {
            const item = (f.items || []).find((i: any) => i.id === id);
            if (item) {
              if (field === 'runs') item.cableSize = result.formattedCableSize;
              if (field === 'length') item.cableLength = newLength;
              if (field === 'method') item.installMethod = newMethod;
              if (field === 'insulation') item.cableInsulation = newInsulation;
              if (field === 'material') item.cableMaterial = newMaterial;
              if (field === 'ambientTemp') item.ambientTemp = newAmbientTemp;
              if (field === 'groupingCount') item.groupingCount = newGroupingCount;
            }
          }
        }
      }
      return next;
    });
  }, [project, defaultMaxCableSize, mutateProject]);

  const recalculateAll = () => {
    const limits = resolveVdLimits(project);

    setCables(prev => prev.map(c => {
      const result = recalculateCable({
        current: c.current,
        isThreePhase: c.isThreePhase,
        lengthMeters: c.length,
        existingCableSize: c.cableSize,
        existingRuns: c.parallelRuns,
        assignedBreakerSize: c.breakerSize,
        powerFactor: project?.powerFactor || 0.85,
        systemVoltage: systemVoltageBase(project?.voltage || 400, c.isThreePhase),
        maxVoltageDropPercent: c.vdLimit ?? (c.isLighting ? limits.lighting : limits.power),
        method: c.method,
        insulation: c.insulation,
        material: c.material,
        ambientTemp: c.ambientTemp,
        groupingCount: c.groupingCount,
        maxCableSize: defaultMaxCableSize,
        code: codeOf(project?.calculationStandard),
      });
      return {
        ...c,
        newCableSize: result.cableSize,
        newParallelRuns: result.parallelRuns,
        newFormattedSize: result.formattedCableSize,
        newVD: result.voltageDropPercent,
        changed: result.changed,
        ampacity: result.ampacity,
        singleAmpacity: result.singleAmpacity,
        isOverloaded: result.isOverloaded,
        breakerSize: result.breakerSize,
        installedVd: result.installedVoltageDropPercent,
        vdFail: result.installedVoltageDropPercent > (c.vdLimit ?? (c.isLighting ? limits.lighting : limits.power)),
      };
    }));
  };

  const applyChanges = async () => {
    setSaving(true);
    const limits = resolveVdLimits(project);
    const changedCables = cables.filter(c => c.changed && (c.newFormattedSize || c.newCableSize !== null));

    try {
      const results = await Promise.all(changedCables.map(async (c) => {
        const url = cablePatchUrl(c.kind, c.id);
        const targetSizeToSave = c.newFormattedSize || `${c.newCableSize} mm²`;
        const body = upsizeBody(targetSizeToSave, c.kind);
        const res = await fetch(url, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...body,
            cableName: c.cableName,
          }),
          keepalive: true,
        });
        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          console.error('Apply upsize failed:', url, res.status, body, errText);
        }
        return res.ok ? c.id : null;
      }));
      const savedIds = new Set(results.filter((r): r is string => r !== null));

      if (savedIds.size < changedCables.length) {
        alert(`Saved ${savedIds.size} of ${changedCables.length} cable upsize${changedCables.length > 1 ? 's' : ''}. See console for failures.`);
      }

      // Optimistically update global ProjectContext so navigating away and back doesn't revert
      mutateProject((prev) => {
        if (!prev) return prev;
        const next = structuredClone(prev);
        for (const c of changedCables) {
          if (!savedIds.has(c.id)) continue;
          const newSize = c.newCableSize ?? c.cableSize;
          const newRuns = c.newParallelRuns ?? c.parallelRuns;
          const targetSize = c.newFormattedSize || formatCableSize(newSize, newRuns);

          if (c.kind === 'incomer') {
            const bldgId = c.id.replace(/^incomer-/, '');
            const b = next.buildings?.find((b: any) => b.id === bldgId);
            if (b) b.incomerCableSize = targetSize;
          } else if (c.kind === 'sdb') {
            const floorId = c.id.replace(/^sdb-/, '');
            for (const b of next.buildings || []) {
              const f = b.floorDesigns?.find((f: any) => f.id === floorId);
              if (f) f.riserCableSize = targetSize;
            }
          } else if (c.kind === 'building') {
            for (const b of next.buildings || []) {
              const bl = (b.buildingLoads || []).find((bl: any) => bl.id === c.id);
              if (bl) bl.cableSize = targetSize;
            }
          } else if (c.kind === 'floor') {
            for (const b of next.buildings || []) {
              for (const f of b.floorDesigns || []) {
                const item = (f.items || []).find((i: any) => i.id === c.id);
                if (item) item.cableSize = targetSize;
              }
            }
          }
        }
        return next;
      });

      setCables(prev => prev.map(c => {
        if (savedIds.has(c.id) && (c.newFormattedSize || c.newCableSize !== null)) {
          const newSize = c.newCableSize ?? c.cableSize;
          const newRuns = c.newParallelRuns ?? c.parallelRuns;
          const newFormatted = c.newFormattedSize || formatCableSize(newSize, newRuns);

          const result = recalculateCable({
            current: c.current,
            isThreePhase: c.isThreePhase,
            lengthMeters: c.length,
            existingCableSize: newSize,
            existingRuns: newRuns,
            assignedBreakerSize: c.breakerSize,
            powerFactor: project?.powerFactor || 0.85,
            systemVoltage: systemVoltageBase(project?.voltage || 400, c.isThreePhase),
            maxVoltageDropPercent: c.vdLimit ?? (c.isLighting ? limits.lighting : limits.power),
            method: c.method,
            insulation: c.insulation,
            material: c.material,
            ambientTemp: c.ambientTemp,
            groupingCount: c.groupingCount,
            maxCableSize: defaultMaxCableSize,
            code: codeOf(project?.calculationStandard),
          });
          return {
            ...c,
            cableSize: newSize,
            parallelRuns: newRuns,
            formattedSize: newFormatted,
            newCableSize: result.cableSize,
            newParallelRuns: result.parallelRuns,
            newFormattedSize: result.formattedCableSize,
            newVD: result.voltageDropPercent,
            changed: result.changed,
            ampacity: result.ampacity,
            singleAmpacity: result.singleAmpacity,
            isOverloaded: result.isOverloaded,
            breakerSize: result.breakerSize,
            installedVd: result.installedVoltageDropPercent,
            vdFail: result.installedVoltageDropPercent > (c.vdLimit ?? (c.isLighting ? limits.lighting : limits.power)),
          };
        }
        return c;
      }));

      // Background refresh to keep in sync with database
      refreshProject().catch(() => {});
    } catch (err) {
      console.error('Failed to apply changes:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleDiscard = () => {
    setShowNavDialog(false);
    if (pendingNavigation.current) {
      router.push(pendingNavigation.current);
      pendingNavigation.current = null;
    }
  };

  const handleSaveAndNavigate = async () => {
    await applyChanges();
    setShowNavDialog(false);
    if (pendingNavigation.current) {
      router.push(pendingNavigation.current);
      pendingNavigation.current = null;
    }
  };

  const applyDefaultsToAll = async () => {
    setApplyingDefaults(true);
    const limits = resolveVdLimits(project);

    try {
      if (project?.id) {
        await fetch(`/api/projects/${project.id}/cables/batch-defaults`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            installMethod: defaultMethod,
            cableInsulation: defaultInsulation,
            cableMaterial: defaultMaterial,
            ambientTemp: defaultAmbientTemp,
            groupingCount: defaultGroupingCount,
          }),
          keepalive: true,
        });
        refreshProject().catch(() => {});
      }

      setCables(prev => prev.map(c => {
        const result = recalculateCable({
          current: c.current,
          isThreePhase: c.isThreePhase,
          lengthMeters: c.length,
          existingCableSize: c.cableSize,
          existingRuns: c.parallelRuns,
          assignedBreakerSize: c.breakerSize,
          powerFactor: project?.powerFactor || 0.85,
          systemVoltage: systemVoltageBase(project?.voltage || 400, c.isThreePhase),
          maxVoltageDropPercent: c.vdLimit ?? (c.isLighting ? limits.lighting : limits.power),
          method: defaultMethod,
          insulation: defaultInsulation,
          material: defaultMaterial,
          ambientTemp: defaultAmbientTemp,
          groupingCount: defaultGroupingCount,
          maxCableSize: defaultMaxCableSize,
          code: codeOf(project?.calculationStandard),
        });
        return {
          ...c,
          method: defaultMethod,
          insulation: defaultInsulation,
          material: defaultMaterial,
          ambientTemp: defaultAmbientTemp,
          groupingCount: defaultGroupingCount,
          newCableSize: result.cableSize,
          newParallelRuns: result.parallelRuns,
          newFormattedSize: result.formattedCableSize,
          newVD: result.voltageDropPercent,
          changed: result.changed,
          ampacity: result.ampacity,
          singleAmpacity: result.singleAmpacity,
          isOverloaded: result.isOverloaded,
          breakerSize: result.breakerSize,
          installedVd: result.installedVoltageDropPercent,
          vdFail: result.installedVoltageDropPercent > (c.vdLimit ?? (c.isLighting ? limits.lighting : limits.power)),
        };
      }));
    } catch (err) {
      console.error('Failed to apply defaults:', err);
    } finally {
      setApplyingDefaults(false);
    }
  };

  const handleLeaveConfirm = () => {
    setShowNavDialog(false);
    if (pendingNavigation.current) {
      router.push(pendingNavigation.current);
    }
  };

  const cablesNeedingUpsize = useMemo(() => cables.filter(c => c.changed), [cables]);

  const cablesByFloor = useMemo(() => cables.reduce((acc, cable) => {
    let key: string;
    const subKey =
      cable.kind === 'incomer'
        ? 'Main Incomer'
        : cable.kind === 'building'
        ? 'Building Loads'
        : cable.kind === 'sdb'
        ? 'SDBs'
        : `Floor ${cable.floor}`;
    if (!selectedBuilding && (project?.buildings.length ?? 0) > 1) {
      key = `${cable.building} — ${subKey}`;
    } else {
      key = subKey;
    }
    if (!acc[key]) acc[key] = [];
    acc[key].push(cable);
    return acc;
  }, {} as Record<string, CableEntry[]>), [cables, selectedBuilding, project?.buildings.length]);

  const floorKeys = useMemo(() => Object.keys(cablesByFloor).sort((a, b) => {
    if (!selectedBuilding && (project?.buildings.length ?? 0) > 1) {
      const [bldgA, subA] = a.split(' — ');
      const [bldgB, subB] = b.split(' — ');
      if (bldgA !== bldgB) {
        const idxA = project?.buildings.findIndex((b) => b.name === bldgA) ?? -1;
        const idxB = project?.buildings.findIndex((b) => b.name === bldgB) ?? -1;
        return idxA - idxB;
      }
      if (subA === 'Main Incomer') return -1;
      if (subB === 'Main Incomer') return 1;
      if (subA === 'Building Loads') return -1;
      if (subB === 'Building Loads') return 1;
      if (subA === 'SDBs') return -1;
      if (subB === 'SDBs') return 1;
      const numA = parseInt(subA?.replace('Floor ', '') || '0', 10);
      const numB = parseInt(subB?.replace('Floor ', '') || '0', 10);
      return numA - numB;
    }

    if (a === 'Main Incomer') return -1;
    if (b === 'Main Incomer') return 1;
    if (a === 'Building Loads') return -1;
    if (b === 'Building Loads') return 1;
    if (a === 'SDBs') return -1;
    if (b === 'SDBs') return 1;
    return parseInt(a.replace('Floor ', ''), 10) - parseInt(b.replace('Floor ', ''), 10);
  }), [cablesByFloor, selectedBuilding, project?.buildings]);

  if (selectedProject && !canView('cableSchedule')) {
    return <AccessRestricted pageTitle="Cable Schedule" />;
  }

  return (
    <div className="p-3 sm:p-5 space-y-4 w-full max-w-none px-3 sm:px-6 2xl:px-8 mx-auto min-h-[80vh]">
      {/* Workflow Stepper: Step 4 */}
      <WorkflowStepper currentStep={4} />

      {/* Read-Only Mode Banner */}
      <ReadOnlyBanner pageKey="cableSchedule" />

      {/* Floating QA Review Tool */}
      <QAReviewDrawer pageKey="cableSchedule" pageTitle="Cable Schedule" />

      {/* Unsaved Changes Banner */}
      {cablesNeedingUpsize.length > 0 && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-3">
            <AlertTriangle size={18} className="text-amber-600 dark:text-amber-400 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                {cablesNeedingUpsize.length} {t('cableSchedule.warningNeedUpsize', 'cables need upsize')}
              </p>
              <p className="text-xs text-amber-800/80 dark:text-amber-300/80">
                {t('cableSchedule.clickApply', 'Click "Apply" to save the new cable sizes to the database')}
              </p>
            </div>
          </div>
          <button
            onClick={applyChanges}
            disabled={saving}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-white-force text-xs font-bold disabled:opacity-50 transition-all shadow-xs shadow-amber-600/25 cursor-pointer"
          >
            <Save size={13} />
            {saving ? t('common.saving', 'Saving…') : t('cableSchedule.apply', 'Apply')}
          </button>
        </div>
      )}

      {/* Header */}
      <div data-tour="cable-header" className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold text-[var(--foreground-color,#f8fafc)] flex items-center gap-2">
              <Cable className="text-orange-600 dark:text-orange-400" />
              {t('cableSchedule.title', 'Cable Schedule')}
            </h1>
          </div>
          <p className="text-sm text-[var(--table-header-color,#64748b)] mt-1">
            {project ? `${project.name} — ` : ''}{t('cableSchedule.subtitle', 'Cable lengths & voltage drop calculator')}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => window.dispatchEvent(new CustomEvent('trigger-procal-cable-schedule-tour'))}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-color,#1f2937)] bg-[var(--card-bg-subtle)] hover:bg-[var(--card-bg,#0b0f19)] hover:border-orange-500/50 text-[var(--foreground-color,#f8fafc)] text-xs font-semibold transition-all shadow-xs cursor-pointer"
            title="Start page interactive guide"
          >
            <HelpCircle size={14} className="text-orange-500" />
            {t('tour.pageTour', 'Page Tour')}
          </button>
          <button
            data-tour="cable-derating"
            onClick={() => setShowSettings(!showSettings)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-all shadow-xs cursor-pointer ${
              showSettings
                ? 'bg-orange-500/15 border-orange-500/40 text-orange-700 dark:text-orange-300'
                : 'border-[var(--border-color,#1f2937)] bg-[var(--card-bg-subtle)] hover:bg-[var(--card-bg,#0b0f19)] hover:border-orange-500/50 text-[var(--foreground-color,#f8fafc)]'
            }`}
          >
            <SlidersHorizontal size={14} className="text-orange-500" />
            {t('cableSchedule.defaultSettings', 'Default Settings')}
          </button>
          <button
            data-tour="cable-recalc"
            onClick={recalculateAll}
            className="group flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-xs font-semibold shadow-sm shadow-orange-600/20 text-white-force transition-all cursor-pointer"
          >
            <RefreshCw size={14} className="group-hover:animate-[spin_1s_linear_infinite]" />
            {t('cableSchedule.recalculateAll', 'Recalculate All')}
          </button>
        </div>
      </div>

      {project ? (
        <>
      {/* Default Settings Drawer */}
      {showSettings && (
        <CableDefaultsDrawer
          defaultMaxCableSize={defaultMaxCableSize}
          setDefaultMaxCableSize={setDefaultMaxCableSize}
          defaultMethod={defaultMethod}
          setDefaultMethod={setDefaultMethod}
          defaultInsulation={defaultInsulation}
          setDefaultInsulation={setDefaultInsulation}
          defaultMaterial={defaultMaterial}
          setDefaultMaterial={setDefaultMaterial}
          defaultAmbientTemp={defaultAmbientTemp}
          setDefaultAmbientTemp={setDefaultAmbientTemp}
          defaultGroupingCount={defaultGroupingCount}
          setDefaultGroupingCount={setDefaultGroupingCount}
          standard={selectedProject?.calculationStandard || project?.calculationStandard}
          applyingDefaults={applyingDefaults}
          onApplyDefaultsToAll={applyDefaultsToAll}
        />
      )}

      {/* Building Selector */}
      {project.buildings.length > 1 && (
        <div data-tour="cable-buildings" className="flex gap-2 flex-wrap items-center">
          <button
            onClick={() => setSelectedBuilding(null)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              selectedBuilding === null
                ? 'bg-orange-600 text-white shadow-sm shadow-orange-600/20 text-white-force'
                : 'bg-[var(--card-bg-subtle,rgba(17,24,39,0.5))] text-[var(--foreground-color,#9ca3af)] hover:text-orange-600 dark:hover:text-orange-400 hover:bg-[var(--card-bg,#0b0f19)] border border-[var(--border-color,#1f2937)]'
            }`}
          >
            {t('cableSchedule.allBuildings', 'All Buildings')}
          </button>
          {project.buildings.map((b) => (
            <button
              key={b.id}
              onClick={() => setSelectedBuilding(b.id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                selectedBuilding === b.id
                  ? 'bg-orange-600 text-white shadow-sm shadow-orange-600/20 text-white-force'
                  : 'bg-[var(--card-bg-subtle,rgba(17,24,39,0.5))] text-[var(--foreground-color,#9ca3af)] hover:text-orange-600 dark:hover:text-orange-400 hover:bg-[var(--card-bg,#0b0f19)] border border-[var(--border-color,#1f2937)]'
              }`}
            >
              {b.name}
            </button>
          ))}
        </div>
      )}

      {/* Summary Stats */}
      <CableSummaryCards cables={cables} project={project} />

      {/* Cable Schedule Table - Grouped by Floor */}
      <div data-tour="cable-table" className="space-y-4">
        {floorKeys.map(key => {
          const groupCables = cablesByFloor[key];
          const displayKey = key.includes('Main Incomer')
            ? key.replace('Main Incomer', t('panel.incomer', 'Main Incomer'))
            : key.includes('Building Loads')
            ? key.replace('Building Loads', t('cableSchedule.buildingLoads', 'Building Loads'))
            : key;
          return (
          <div key={key} className="rounded-xl border border-[var(--border-color,#1f2937)] hover:border-orange-500/40 bg-[var(--card-bg,#0b0f19)] shadow-xs overflow-hidden transition-all">
            <div className="flex items-center justify-between px-4 py-3 bg-[var(--card-bg-subtle,#111827)] border-b border-[var(--border-color,#1f2937)]">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-2 h-2 rounded-full bg-orange-500 shadow-sm shadow-orange-500/50 shrink-0" />
                <span className="text-sm font-bold text-[var(--foreground-color,#f8fafc)] tracking-tight truncate">{displayKey}</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-orange-500/10 dark:bg-orange-500/15 text-orange-700 dark:text-orange-300 border border-orange-500/30 shrink-0">
                  {groupCables.length} {t('cableSchedule.circuits', 'circuits')}
                </span>
              </div>
            </div>

            <div className="w-full overflow-x-auto custom-scrollbar">
              <table className="cable-schedule-table">
                <thead>
                  <tr>
                    <th className="text-center sticky start-0 z-20" title="Circuit &amp; Tag identifier">
                      {t('cableSchedule.circuitTag', 'CIRCUIT & TAG')}
                    </th>
                    <th className="text-center" title="Design Load Current (Ib)">{t('cableSchedule.thCurrent', 'LOAD (A)')}</th>
                    <th className="text-center" title="Parallel Runs">{t('cableSchedule.runs', 'RUNS')}</th>
                    <th className="text-center" title="Conductor Cross Section">{t('cableSchedule.thSize', 'SIZE')}</th>
                    <th className="text-center" title="Installation Reference Method">{t('cableSchedule.method', 'METHOD')}</th>
                    <th className="text-center" title="Insulation Type">{t('cableSchedule.thInsulation', 'INS')}</th>
                    <th className="text-center" title="Conductor Material">{t('cableSchedule.thMaterial', 'MAT')}</th>
                    <th className="text-center" title="Ambient Temperature (°C)">{t('cableSchedule.thTemp', 'TEMP')}</th>
                    <th className="text-center" title="Grouping Derating Factor (cables)">{t('cableSchedule.thGrouping', 'GRP')}</th>
                    <th className="text-center" title="Continuous Derated Ampacity (Iz)">{t('cableSchedule.thAmpacity', 'AMP (Iz)')}</th>
                    <th className="text-center" title="Route Length in Meters">{t('cableSchedule.thLength', 'LENGTH')}</th>
                    <th className="text-center" title="Proposed Upsize Cable">{t('cableSchedule.newCable', 'NEW CABLE')}</th>
                    <th className="text-center" title="Calculated Voltage Drop Percentage">{t('cableSchedule.vd', 'V.DROP')}</th>
                    <th className="text-center" title="Compliance Status">{t('cableSchedule.status', 'STATUS')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-color,#1f2937)]">
                  {groupCables.map((c) => (
                    <CableScheduleRow
                      key={c.id}
                      c={c}
                      project={project}
                      selectedBuilding={selectedBuilding}
                      calculationStandard={selectedProject?.calculationStandard}
                      onUpdateField={updateCableField}
                      t={t}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          );
        })}
      </div>

      {/* Legend */}
      <div className="text-[11px] text-[var(--table-header-color,#64748b)] space-y-1 pt-2">
        <p>• {t('cableSchedule.legend1', 'VD ≤ 3%: Ideal for Lighting & General circuits')}</p>
        <p>• {t('cableSchedule.legend2', 'VD ≤ 5%: Compliant with standard (IEC 60364-5-52 / BS 7671)')}</p>
        <p>• {t('cableSchedule.legend3', 'VD > 5%: Non-compliant — cable needs upsize')}</p>
      </div>

      {/* Unsaved Changes Dialog */}
      {showNavDialog && (
        <CableUnsavedDialog
          saving={saving}
          onDiscard={handleDiscard}
          onSaveAndNavigate={handleSaveAndNavigate}
        />
      )}
        </>
      ) : loading || contextLoading ? (
        <PageSkeleton titleWidth="w-56" rowCount={8} />
      ) : (
        <div className="flex flex-col items-center justify-center min-h-[60vh] text-center p-8">
          <Cable size={40} className="text-slate-600 mb-3" />
          <p className="text-slate-400 text-sm">{t('common.selectProject', 'Select a project first.')}</p>
        </div>
      )}
    </div>
  );
}
