'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */

import { memo } from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import MethodSelector from '@/components/MethodSelector';
import { TraceableCell } from '@/components/common/TraceableCell';
import {
  type CableEntry,
  CableLengthInput,
} from '@/components/cable-schedule/cable-schedule-types';
import {
  formatCableSizeFor,
  calculateCableAmpacity,
} from '@/lib/calculations/cables';
import { codeOf } from '@/lib/calculations/codes';
import {
  buildDesignCurrentTrace,
  buildCableAmpacityTrace,
  buildVoltageDropTrace,
} from '@/lib/calculations/trace-engine';
import type { Project } from '@/types';

export interface CableScheduleRowProps {
  c: CableEntry;
  project: Project | null;
  selectedBuilding: string | null;
  calculationStandard?: string | null;
  onUpdateField: (id: string, field: string, value: any) => void;
  t: (key: string, fallback?: string) => string;
}

export const CableScheduleRow = memo(function CableScheduleRow({
  c,
  project,
  selectedBuilding,
  calculationStandard,
  onUpdateField,
  t,
}: CableScheduleRowProps) {
  const effectiveStd = calculationStandard || project?.calculationStandard;

  return (
    <tr className="hover:bg-[var(--card-bg-subtle)] transition-colors">
      {/* Circuit Name & Tag combined */}
      <td className="text-center sticky start-0 z-10">
        <div className="flex flex-col items-center justify-center">
          <span className="font-semibold text-[var(--foreground-color,#f8fafc)] text-xs">{c.name}</span>
          <div className="flex items-center justify-center gap-1.5 mt-0.5">
            <span className="font-mono text-[10px] text-[var(--table-header-color,#64748b)] bg-[var(--card-bg-subtle)] border border-[var(--border-color,#1f2937)] px-1.5 py-0.5 rounded">
              {c.cableName}
            </span>
            {!selectedBuilding && (
              <span className="text-[10px] text-[var(--table-header-color,#64748b)] font-medium">{c.building}</span>
            )}
          </div>
        </div>
      </td>

      {/* Load Current */}
      <td className="text-center font-mono">
        <TraceableCell
          getTrace={() =>
            buildDesignCurrentTrace({
              loadName: `${c.building} - ${c.name}`,
              powerKw: c.isThreePhase
                ? (Math.sqrt(3) * (project?.voltage || 400) * c.current * (project?.powerFactor || 0.85)) / 1000
                : ((project?.voltage ? project.voltage / Math.sqrt(3) : 230) * c.current * (project?.powerFactor || 0.85)) / 1000,
              powerFactor: project?.powerFactor || 0.85,
              voltageV: c.isThreePhase ? (project?.voltage || 400) : Math.round((project?.voltage || 400) / Math.sqrt(3)),
              isThreePhase: c.isThreePhase,
              calculatedCurrentA: c.current,
              calculationStandard: effectiveStd,
            })
          }
        >
          <div className="flex items-center justify-center gap-1.5">
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                c.isThreePhase
                  ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30'
                  : 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30'
              }`}
              title={c.isThreePhase ? '3-Phase' : '1-Phase'}
            >
              {c.isThreePhase ? '3Ø' : '1Ø'}
            </span>
            <span className="font-bold text-[var(--foreground-color,#f8fafc)] text-xs">{c.current.toFixed(1)}A</span>
          </div>
        </TraceableCell>
      </td>

      {/* Runs */}
      <td className="text-center">
        <select
          value={c.parallelRuns || 1}
          onChange={(e) => onUpdateField(c.id, 'runs', parseInt(e.target.value, 10) || 1)}
          className="bg-[var(--input-bg)] hover:bg-[var(--card-bg-subtle)] border border-[var(--border-color,#1f2937)] hover:border-orange-500/40 rounded-md px-2 py-1 text-xs text-[var(--foreground-color,#f8fafc)] font-mono font-bold transition-colors cursor-pointer focus:outline-none focus:ring-1 focus:ring-orange-500 shadow-2xs"
          title="Runs per phase"
        >
          {Array.from(new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, c.parallelRuns || 1]))
            .sort((a, b) => a - b)
            .map((num) => (
              <option key={num} value={num}>
                {num}x
              </option>
            ))}
        </select>
      </td>

      {/* Size */}
      <td className="text-center font-mono font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap text-xs">
        <TraceableCell
          getTrace={() => {
            const amp = calculateCableAmpacity(c.cableSize, c.isThreePhase, {
              material: c.material,
              insulation: c.insulation,
              ambientTemp: c.ambientTemp,
              groupingCount: c.groupingCount,
              installMethod: c.method,
              parallelRuns: c.parallelRuns || 1,
              code: codeOf(effectiveStd),
            });
            const sysVolt = c.isThreePhase ? (project?.voltage || 400) : Math.round((project?.voltage || 400) / Math.sqrt(3));
            return buildCableAmpacityTrace({
              circuitName: `${c.building} - ${c.name}`,
              cableSizeMm2: c.cableSize,
              parallelRuns: c.parallelRuns || 1,
              material: c.material,
              insulation: c.insulation,
              installMethod: `Method ${c.method}`,
              ambientTempC: c.ambientTemp,
              groupingCount: c.groupingCount,
              tempFactor: amp.tempFactor ?? 1.0,
              groupFactor: amp.groupFactor ?? 1.0,
              nominalAmpacityPerRun: amp.singleNominalAmpacity,
              deratedAmpacityPerRun: amp.singleDeratedAmpacity,
              totalDeratedAmpacity: amp.deratedAmpacity,
              breakerSizeA: c.breakerSize,
              designCurrentA: c.current,
              calculationStandard: effectiveStd,
              isThreePhase: c.isThreePhase,
              lengthM: c.length,
              voltageDropPercent: c.newVD ?? undefined,
              maxDropPercentLimit: project?.maxVoltageDropPower || 5.0,
              powerFactor: project?.powerFactor || 0.85,
              systemVoltageV: sysVolt,
            });
          }}
        >
          {formatCableSizeFor(c.formattedSize || c.cableSize, calculationStandard)}
        </TraceableCell>
      </td>

      {/* Method */}
      <td className="text-center">
        <MethodSelector
          value={c.method}
          onChange={(method) => onUpdateField(c.id, 'method', method)}
          compact
          standard={effectiveStd}
        />
      </td>

      {/* Insulation */}
      <td className="text-center">
        <select
          value={c.insulation}
          onChange={(e) => onUpdateField(c.id, 'insulation', e.target.value)}
          className="bg-[var(--input-bg)] hover:bg-[var(--card-bg-subtle)] border border-[var(--border-color,#1f2937)] hover:border-orange-500/40 rounded-md px-1.5 py-1 text-[11px] text-[var(--foreground-color,#f8fafc)] font-medium cursor-pointer focus:outline-none focus:ring-1 focus:ring-orange-500 shadow-2xs"
        >
          <option value="XLPE">XLPE</option>
          <option value="PVC">PVC</option>
        </select>
      </td>

      {/* Material */}
      <td className="text-center">
        <select
          value={c.material}
          onChange={(e) => onUpdateField(c.id, 'material', e.target.value)}
          className="bg-[var(--input-bg)] hover:bg-[var(--card-bg-subtle)] border border-[var(--border-color,#1f2937)] hover:border-orange-500/40 rounded-md px-1.5 py-1 text-[11px] text-[var(--foreground-color,#f8fafc)] font-medium cursor-pointer focus:outline-none focus:ring-1 focus:ring-orange-500 shadow-2xs"
          title="Copper or aluminum conductor"
        >
          <option value="copper">Cu</option>
          <option value="aluminum">Al</option>
        </select>
      </td>

      {/* Temp */}
      <td className="text-center">
        <select
          value={c.ambientTemp}
          onChange={(e) => onUpdateField(c.id, 'ambientTemp', parseFloat(e.target.value) || 30)}
          className="bg-[var(--input-bg)] hover:bg-[var(--card-bg-subtle)] border border-[var(--border-color,#1f2937)] hover:border-orange-500/40 rounded-md px-1.5 py-1 text-[11px] text-[var(--foreground-color,#f8fafc)] font-medium cursor-pointer focus:outline-none focus:ring-1 focus:ring-orange-500 shadow-2xs"
        >
          {[10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60].map((temp) => (
            <option key={temp} value={temp}>
              {temp}°
            </option>
          ))}
        </select>
      </td>

      {/* Grouping */}
      <td className="text-center">
        <select
          value={c.groupingCount}
          onChange={(e) => onUpdateField(c.id, 'groupingCount', parseInt(e.target.value) || 1)}
          className="bg-[var(--input-bg)] hover:bg-[var(--card-bg-subtle)] border border-[var(--border-color,#1f2937)] hover:border-orange-500/40 rounded-md px-1.5 py-1 text-[11px] text-[var(--foreground-color,#f8fafc)] font-medium cursor-pointer focus:outline-none focus:ring-1 focus:ring-orange-500 shadow-2xs"
        >
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 12, 16, 20].map((num) => (
            <option key={num} value={num}>
              {num}x
            </option>
          ))}
        </select>
      </td>

      {/* Ampacity */}
      <td className="text-center font-mono">
        <TraceableCell
          getTrace={() => {
            const amp = calculateCableAmpacity(c.cableSize, c.isThreePhase, {
              material: c.material,
              insulation: c.insulation,
              ambientTemp: c.ambientTemp,
              groupingCount: c.groupingCount,
              installMethod: c.method,
              parallelRuns: c.parallelRuns || 1,
              code: codeOf(effectiveStd),
            });
            const sysVolt = c.isThreePhase ? (project?.voltage || 400) : Math.round((project?.voltage || 400) / Math.sqrt(3));
            return buildCableAmpacityTrace({
              circuitName: `${c.building} - ${c.name}`,
              cableSizeMm2: c.cableSize,
              parallelRuns: c.parallelRuns || 1,
              material: c.material,
              insulation: c.insulation,
              installMethod: `Method ${c.method}`,
              ambientTempC: c.ambientTemp,
              groupingCount: c.groupingCount,
              tempFactor: amp.tempFactor ?? 1.0,
              groupFactor: amp.groupFactor ?? 1.0,
              nominalAmpacityPerRun: amp.singleNominalAmpacity,
              deratedAmpacityPerRun: amp.singleDeratedAmpacity,
              totalDeratedAmpacity: amp.deratedAmpacity,
              breakerSizeA: c.breakerSize,
              designCurrentA: c.current,
              calculationStandard: effectiveStd,
              isThreePhase: c.isThreePhase,
              lengthM: c.length,
              voltageDropPercent: c.newVD ?? undefined,
              maxDropPercentLimit: project?.maxVoltageDropPower || 5.0,
              powerFactor: project?.powerFactor || 0.85,
              systemVoltageV: sysVolt,
            });
          }}
        >
          <div className="flex flex-col items-center justify-center">
            <span
              className={`font-bold text-xs ${
                c.isOverloaded || c.ampacity < c.current
                  ? 'text-rose-700 dark:text-rose-400'
                  : c.breakerSize && c.ampacity < c.breakerSize
                  ? 'text-amber-800 dark:text-amber-300'
                  : 'text-sky-700 dark:text-sky-400'
              }`}
              title={
                c.isOverloaded || c.ampacity < c.current
                  ? `Overloaded! Installed Ampacity (${c.ampacity}A) < Current (${c.current.toFixed(1)}A)`
                  : c.breakerSize && c.ampacity < c.breakerSize
                  ? `Under-protected! Ampacity (${c.ampacity}A) < Breaker (${c.breakerSize}A)`
                  : `Continuous derated ampacity across ${c.parallelRuns || 1} run(s)`
              }
            >
              {c.ampacity}A
            </span>
            {c.parallelRuns > 1 && (
              <span className="text-[10px] text-[var(--table-header-color,#64748b)] font-normal">
                ({c.parallelRuns}×{c.singleAmpacity}A)
              </span>
            )}
          </div>
        </TraceableCell>
      </td>

      {/* Length */}
      <td className="text-center">
        <CableLengthInput
          value={c.length}
          onCommit={(newLen) => onUpdateField(c.id, 'length', newLen)}
          ariaLabel={t('cableSchedule.cableLength', 'Cable length (meters)')}
        />
      </td>

      {/* New Cable Proposal */}
      <td
        className={`text-center font-mono font-bold whitespace-nowrap text-xs ${
          c.changed || (c.breakerSize && c.ampacity < c.breakerSize)
            ? 'text-amber-800 dark:text-amber-300'
            : 'text-[var(--table-header-color,#64748b)]'
        }`}
      >
        {c.changed || (c.breakerSize && c.ampacity < c.breakerSize)
          ? formatCableSizeFor(c.newFormattedSize || c.newCableSize, calculationStandard)
          : '—'}
      </td>

      {/* Voltage Drop */}
      <td className="text-center font-mono text-xs">
        {c.newVD !== null ? (
          <TraceableCell
            getTrace={() => {
              const sysVolt = c.isThreePhase ? (project?.voltage || 400) : Math.round((project?.voltage || 400) / Math.sqrt(3));
              const dropVolts = ((c.newVD || 0) / 100) * sysVolt;
              return buildVoltageDropTrace({
                circuitName: `${c.building} - ${c.name}`,
                currentA: c.current,
                lengthM: c.length,
                cableSizeMm2: c.newCableSize || c.cableSize,
                parallelRuns: c.newParallelRuns || c.parallelRuns || 1,
                conductorMaterial: c.material,
                insulation: c.insulation,
                powerFactor: project?.powerFactor || 0.85,
                systemVoltageV: sysVolt,
                isThreePhase: c.isThreePhase,
                dropVolts,
                dropPercent: c.newVD || 0,
                maxDropPercentLimit: project?.maxVoltageDropPower || 5.0,
                calculationStandard: effectiveStd,
              });
            }}
          >
            <span
              className={`inline-block px-1.5 py-0.5 rounded font-semibold ${
                c.newVD > 5
                  ? 'bg-rose-500/15 text-rose-800 dark:text-rose-400 border border-rose-500/30'
                  : c.newVD > 3
                  ? 'bg-amber-500/15 text-amber-900 dark:text-amber-300 border border-amber-500/30'
                  : 'text-[var(--foreground-color,#f8fafc)]'
              }`}
            >
              {c.newVD.toFixed(2)}%
            </span>
          </TraceableCell>
        ) : (
          <span className="text-[var(--table-header-color,#64748b)]">—</span>
        )}
      </td>

      {/* Status */}
      <td className="text-center">
        <TraceableCell
          getTrace={() => {
            const sysVolt = c.isThreePhase ? (project?.voltage || 400) : Math.round((project?.voltage || 400) / Math.sqrt(3));
            const dropVolts = ((c.newVD || 0) / 100) * sysVolt;
            return buildVoltageDropTrace({
              circuitName: `${c.building} - ${c.name}`,
              currentA: c.current,
              lengthM: c.length,
              cableSizeMm2: c.newCableSize || c.cableSize,
              parallelRuns: c.newParallelRuns || c.parallelRuns || 1,
              conductorMaterial: c.material,
              insulation: c.insulation,
              powerFactor: project?.powerFactor || 0.85,
              systemVoltageV: sysVolt,
              isThreePhase: c.isThreePhase,
              dropVolts,
              dropPercent: c.newVD || 0,
              maxDropPercentLimit: c.vdLimit ?? project?.maxVoltageDropPower ?? 5.0,
              calculationStandard: effectiveStd,
            });
          }}
        >
          {c.isOverloaded || c.ampacity < c.current ? (
            <span
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-500/15 border border-rose-600/40 text-rose-800 dark:text-rose-300 font-bold text-[11px] shadow-2xs"
              title={`Ampacity ${c.ampacity}A < Current ${c.current.toFixed(1)}A`}
            >
              <AlertTriangle size={12} /> {t('cableSchedule.overload', 'OVERLOAD')}
            </span>
          ) : c.breakerSize && c.ampacity < c.breakerSize ? (
            <span
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-600/40 text-amber-900 dark:text-amber-300 font-bold text-[11px] shadow-2xs"
              title={`Under-protected: Ampacity ${c.ampacity}A < Breaker ${c.breakerSize}A (IEC 60364-4-43 §433.1)`}
            >
              <AlertTriangle size={12} /> {t('cableSchedule.upsize', 'UP')}
            </span>
          ) : c.vdFail ? (
            <span
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-500/15 border border-rose-600/40 text-rose-800 dark:text-rose-300 font-bold text-[11px] shadow-2xs"
              title={`Installed cable ΔV ${(c.installedVd ?? 0).toFixed(2)}% exceeds the ${c.vdLimit}% ${c.isLighting ? 'lighting' : 'power'} limit (IEC 60364-5-52 §525)`}
            >
              <AlertTriangle size={12} /> VD {t('cableSchedule.upsize', 'FAIL')}
            </span>
          ) : c.changed ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-600/40 text-amber-900 dark:text-amber-300 font-bold text-[11px] shadow-2xs">
              <AlertTriangle size={12} /> {t('cableSchedule.upsize', 'UP')}
            </span>
          ) : c.newVD !== null ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-600/50 text-emerald-800 dark:text-emerald-300 font-bold text-[11px] shadow-2xs">
              <Check size={12} /> {t('cableSchedule.ok', 'OK')}
            </span>
          ) : (
            <span className="text-[var(--table-header-color,#64748b)]">—</span>
          )}
        </TraceableCell>
      </td>
    </tr>
  );
});
