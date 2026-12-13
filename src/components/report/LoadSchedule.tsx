import type { Project } from '@/types';
import { aggregateLoadRows } from '@/lib/reports/aggregates';
import { phaseBalance } from '@/lib/calculations/phaseBalance';

export interface LoadScheduleProps {
  project: Project;
  buildingId?: string;
  showHeader?: boolean;
}

export default function LoadSchedule({
  project,
  buildingId,
  showHeader = true,
}: LoadScheduleProps) {
  const allRows = aggregateLoadRows(project);
  const rows = buildingId ? allRows.filter((r) => r.buildingId === buildingId) : allRows;

  // Project or Building-level balance summary
  const targetBuildings = buildingId
    ? project.buildings.filter((b) => b.id === buildingId)
    : project.buildings;

  const allItems = targetBuildings.flatMap((b) => [
    ...b.floorDesigns.flatMap((fd) => fd.items),
    ...(b.buildingLoads ?? []),
  ]);

  const summary = phaseBalance(allItems as never, project as never);

  const totalConnectedKva = rows.reduce((s, r) => s + (r.connectedLoadKva ?? r.connectedLoadKw), 0);
  const totalConnectedKw = rows.reduce((s, r) => s + r.connectedLoadKw, 0);
  const totalDemandKva = summary.totalKva ?? 0;
  const totalDemandKw = summary.totalKw ?? 0;
  const maxCurrentA = summary.maxPhaseCurrent ?? 0;
  const l1Current = summary.phaseCurrent?.[0] ?? 0;
  const l2Current = summary.phaseCurrent?.[1] ?? 0;
  const l3Current = summary.phaseCurrent?.[2] ?? 0;

  return (
    <div className="space-y-4 font-sans text-slate-900">
      {showHeader && (
        <div className="flex items-center justify-between text-xs text-slate-500 mb-1 font-mono">
          <span className="font-semibold text-slate-900">{project.name}</span>
          <span>{project.date || new Date().toLocaleDateString()}</span>
        </div>
      )}

      <div className="flex items-center justify-between border-b pb-2">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-l-4 border-amber-500 pl-2.5">
          Load Analysis &amp; Phase Balancing Schedule
        </h2>
        <span className="text-[11px] font-mono text-slate-600">
          Standard: <span className="font-bold text-slate-900">{project.calculationStandard ?? 'IEC 60364'}</span>
        </span>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-4 gap-2.5 my-3">
        <div className="border border-amber-200 rounded-lg p-2 text-center bg-amber-50/60 shadow-xs">
          <span className="text-[10px] font-bold uppercase text-amber-800 block">Total Connected</span>
          <span className="text-sm font-black text-amber-950 font-mono">{totalConnectedKva.toFixed(1)} kVA</span>
          <span className="text-[10px] text-amber-700 font-mono block">{totalConnectedKw.toFixed(1)} kW</span>
        </div>
        <div className="border border-sky-200 rounded-lg p-2 text-center bg-sky-50/60 shadow-xs">
          <span className="text-[10px] font-bold uppercase text-sky-800 block">Max Demand</span>
          <span className="text-sm font-black text-sky-950 font-mono">{totalDemandKva.toFixed(1)} kVA</span>
          <span className="text-[10px] text-sky-700 font-mono block">{totalDemandKw.toFixed(1)} kW</span>
        </div>
        <div className="border border-emerald-200 rounded-lg p-2 text-center bg-emerald-50/60 shadow-xs">
          <span className="text-[10px] font-bold uppercase text-emerald-800 block">Phase Balance (L1/L2/L3)</span>
          <span className="text-xs font-mono font-bold text-emerald-950">
            {l1Current.toFixed(0)}A / {l2Current.toFixed(0)}A / {l3Current.toFixed(0)}A
          </span>
        </div>
        <div className="border border-purple-200 rounded-lg p-2 text-center bg-purple-50/60 shadow-xs">
          <span className="text-[10px] font-bold uppercase text-purple-800 block">Max Phase Current</span>
          <span className="text-sm font-black text-purple-950 font-mono">{maxCurrentA.toFixed(1)} A</span>
        </div>
      </div>

      {/* Engineering Load Table */}
      <table className="w-full text-center text-xs border border-slate-300 rounded-lg overflow-hidden shadow-xs">
        <thead>
          <tr className="bg-slate-900 text-white text-[10px] font-bold uppercase tracking-wider">
            <th className="p-2 border-r border-slate-800 text-center">#</th>
            <th className="p-2 border-r border-slate-800 text-center">Building</th>
            <th className="p-2 border-r border-slate-800 text-center">Floor</th>
            <th className="p-2 border-r border-slate-800 text-center">Load / Circuit</th>
            <th className="p-2 border-r border-slate-800 text-center">Type</th>
            <th className="p-2 border-r border-slate-800 text-center">Conn. (kVA)</th>
            <th className="p-2 border-r border-slate-800 text-center">DF</th>
            <th className="p-2 border-r border-slate-800 text-center">Demand (kVA)</th>
            <th className="p-2 border-r border-slate-800 text-center">Phase</th>
            <th className="p-2 border-r border-slate-800 text-center">L1 (A)</th>
            <th className="p-2 border-r border-slate-800 text-center">L2 (A)</th>
            <th className="p-2 border-r border-slate-800 text-center">L3 (A)</th>
            <th className="p-2 text-center">PF</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200 text-slate-800">
          {rows.map((row, idx) => (
            <tr
              key={`${row.buildingId}-${row.floor}-${idx}`}
              className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-100'}
            >
              <td className="p-2 border-r border-slate-200 font-mono text-slate-500 text-center">{idx + 1}</td>
              <td className="p-2 border-r border-slate-200 font-medium text-center">{row.buildingName}</td>
              <td className="p-2 border-r border-slate-200 text-center font-mono">
                {row.floor === 0 ? 'MDB' : `F${row.floor}`}
              </td>
              <td className="p-2 border-r border-slate-200 font-bold text-slate-900 text-center">{row.name}</td>
              <td className="p-2 border-r border-slate-200 text-center text-[10px] font-mono">
                <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700">
                  {row.type}
                </span>
              </td>
              <td className="p-2 border-r border-slate-200 text-center font-mono text-slate-600">
                {(row.connectedLoadKva ?? row.connectedLoadKw).toFixed(1)}
              </td>
              <td className="p-2 border-r border-slate-200 text-center font-mono text-slate-600">
                {row.demandFactor.toFixed(2)}
              </td>
              <td className="p-2 border-r border-slate-200 text-center font-mono font-bold text-slate-900">
                {row.maxDemandKva.toFixed(1)}
              </td>
              <td className="p-2 border-r border-slate-200 text-center font-mono font-bold text-amber-700">
                {row.phase === 3 ? '3Φ' : '1Φ'}
              </td>
              <td className="p-2 border-r border-slate-200 text-center font-mono text-slate-900">
                {row.currentL1 > 0 ? row.currentL1.toFixed(1) : '—'}
              </td>
              <td className="p-2 border-r border-slate-200 text-center font-mono text-slate-900">
                {row.currentL2 > 0 ? row.currentL2.toFixed(1) : '—'}
              </td>
              <td className="p-2 border-r border-slate-200 text-center font-mono text-slate-900">
                {row.currentL3 > 0 ? row.currentL3.toFixed(1) : '—'}
              </td>
              <td className="p-2 text-center font-mono text-slate-600">
                {row.powerFactor.toFixed(2)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="bg-slate-100 text-slate-900 font-bold text-xs border-t-2 border-slate-300">
            <td colSpan={5} className="p-2 border-r border-slate-200 uppercase tracking-wider text-center">
              Total System Max Demand:
            </td>
            <td className="p-2 border-r border-slate-200 text-center font-mono">
              {totalConnectedKva.toFixed(1)} kVA
            </td>
            <td className="p-2 border-r border-slate-200 text-center font-mono">—</td>
            <td className="p-2 border-r border-slate-200 text-center font-mono text-amber-700">
              {totalDemandKva.toFixed(1)} kVA
            </td>
            <td className="p-2 border-r border-slate-200 text-center font-mono">3Φ</td>
            <td className="p-2 border-r border-slate-200 text-center font-mono">
              {l1Current.toFixed(1)}A
            </td>
            <td className="p-2 border-r border-slate-200 text-center font-mono">
              {l2Current.toFixed(1)}A
            </td>
            <td className="p-2 border-r border-slate-200 text-center font-mono">
              {l3Current.toFixed(1)}A
            </td>
            <td className="p-2 text-center font-mono">
              {(project.powerFactor || 0.85).toFixed(2)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
