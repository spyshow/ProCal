import React from 'react';
import { createRequire } from 'module';
const requireModule = createRequire(import.meta.url);
const ReactDOMServer = requireModule('react-dom/server');
import type { Project, ProjectRevision } from '@/types';
import { createFindBreaker, type EquipmentItem, type FindBreaker } from '@/lib/calculations/feeders';
import type { BreakerSettingItem } from './aggregates';
import { REPORT_COMPILED_CSS } from './report-css';
import CoverPage from '@/components/report/CoverPage';
import LoadSchedule from '@/components/report/LoadSchedule';
import MDBScheduleTable from '@/components/report/MDBScheduleTable';
import CableScheduleTable from '@/components/report/CableScheduleTable';
import BreakerScheduleTable from '@/components/report/BreakerScheduleTable';
import VDScheduleTable from '@/components/report/VDScheduleTable';
import ShortCircuitScheduleTable from '@/components/report/ShortCircuitScheduleTable';
import BOMScheduleTable from '@/components/report/BOMScheduleTable';
import ReportHeader from '@/components/report/ReportHeader';
import { runInStaticReportMode } from '@/components/common/static-report-mode';

export interface RenderReportHtmlOptions {
  project: Project;
  buildingId?: string;
  manufacturer?: string;
  equipment?: EquipmentItem[];
  breakerSettings?: BreakerSettingItem[];
  revisions?: ProjectRevision[];
  companyName?: string;
  companyLogoUrl?: string;
}

export function renderReportHtml(options: RenderReportHtmlOptions): string {
  const {
    project,
    buildingId,
    manufacturer,
    equipment = [],
    breakerSettings = [],
    revisions = options.revisions ?? (project as unknown as { revisions?: ProjectRevision[] }).revisions ?? [],
    companyName = 'ProCal — Low Voltage Electrical Design , Solved',
    companyLogoUrl,
  } = options;

  const prefManufacturer = manufacturer || project.preferredManufacturer;

  const findBreaker: FindBreaker = createFindBreaker(
    equipment,
    {
      ACB: project.defaultAcbFamilyId ?? undefined,
      MCCB: project.defaultMccbFamilyId ?? undefined,
      MCB: project.defaultMcbFamilyId ?? undefined,
    },
    prefManufacturer
  );

  const reportMarkup = runInStaticReportMode(() =>
    ReactDOMServer.renderToStaticMarkup(
    <div className="report-root w-full bg-white text-slate-900">
      {/* Page 1: Cover Page */}
      <div className="w-full bg-white text-slate-900 p-2">
        <CoverPage
          project={project}
          companyName={companyName}
          companyLogoUrl={companyLogoUrl}
          revisions={revisions}
          findBreaker={findBreaker}
          breakerSettings={breakerSettings}
        />
      </div>

      {/* Page 2: Load Analysis & Balancing */}
      <div style={{ pageBreakBefore: 'always', breakBefore: 'page' }} className="print-page-container w-full p-2 bg-white text-slate-900">
        <ReportHeader project={project} companyName={companyName} companyLogoUrl={companyLogoUrl} title={project.name} subtitle="LOAD ANALYSIS & PHASE BALANCING SCHEDULE" />
        <LoadSchedule project={project} buildingId={buildingId} showHeader={false} />
      </div>

      {/* Page 3: Main Distribution Board Schedule */}
      <div style={{ pageBreakBefore: 'always', breakBefore: 'page' }} className="print-page-container w-full p-2 bg-white text-slate-900">
        <ReportHeader project={project} companyName={companyName} companyLogoUrl={companyLogoUrl} title={project.name} subtitle="MAIN DISTRIBUTION BOARD (MDB) FEEDER SCHEDULE" />
        <MDBScheduleTable project={project} buildingId={buildingId} equipment={equipment} findBreaker={findBreaker} showHeader={false} />
      </div>

      {/* Page 4: Cable Sizing & Installation Schedule */}
      <div style={{ pageBreakBefore: 'always', breakBefore: 'page' }} className="print-page-container w-full p-2 bg-white text-slate-900">
        <ReportHeader project={project} companyName={companyName} companyLogoUrl={companyLogoUrl} title={project.name} subtitle="CABLE SIZING & INSTALLATION SCHEDULE" />
        <CableScheduleTable project={project} buildingId={buildingId} equipment={equipment} findBreaker={findBreaker} showHeader={false} />
      </div>

      {/* Page 5: Breakers & Selectivity Protection Schedule */}
      <div style={{ pageBreakBefore: 'always', breakBefore: 'page' }} className="print-page-container w-full p-2 bg-white text-slate-900">
        <ReportHeader project={project} companyName={companyName} companyLogoUrl={companyLogoUrl} title={project.name} subtitle="CIRCUIT BREAKERS & SELECTIVITY PROTECTION SCHEDULE" />
        <BreakerScheduleTable
          project={project}
          buildingId={buildingId}
          manufacturer={prefManufacturer}
          equipment={equipment}
          breakerSettings={breakerSettings}
          findBreaker={findBreaker}
          showHeader={false}
        />
      </div>

      {/* Page 6: Voltage Drop & Compliance Analysis */}
      <div style={{ pageBreakBefore: 'always', breakBefore: 'page' }} className="print-page-container w-full p-2 bg-white text-slate-900">
        <ReportHeader project={project} companyName={companyName} companyLogoUrl={companyLogoUrl} title={project.name} subtitle="VOLTAGE DROP & COMPLIANCE ANALYSIS SCHEDULE" />
        <VDScheduleTable project={project} buildingId={buildingId} equipment={equipment} findBreaker={findBreaker} showHeader={false} />
      </div>

      {/* Page 7: Short-Circuit Fault Analysis */}
      <div style={{ pageBreakBefore: 'always', breakBefore: 'page' }} className="print-page-container w-full p-2 bg-white text-slate-900">
        <ReportHeader project={project} companyName={companyName} companyLogoUrl={companyLogoUrl} title={project.name} subtitle="SHORT-CIRCUIT FAULT ANALYSIS SCHEDULE" />
        <ShortCircuitScheduleTable project={project} buildingId={buildingId} equipment={equipment} findBreaker={findBreaker} showHeader={false} />
      </div>

      {/* Page 8: Bill of Materials & Equipment Procurement */}
      <div style={{ pageBreakBefore: 'always', breakBefore: 'page' }} className="print-page-container w-full p-2 bg-white text-slate-900">
        <ReportHeader project={project} companyName={companyName} companyLogoUrl={companyLogoUrl} title={project.name} subtitle="BILL OF MATERIALS & PROCUREMENT SCHEDULE" />
        <BOMScheduleTable
          project={project}
          buildingId={buildingId}
          equipment={equipment}
          breakerSettings={breakerSettings}
          findBreaker={findBreaker}
          showHeader={false}
        />
      </div>
    </div>
    )
  );

  return wrapReportMarkup(reportMarkup, `${project.name} - Engineering Package`, Boolean(project.isTrial));
}

export function wrapReportMarkup(markup: string, title = 'Engineering Package', isTrial = false): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeXml(title)}</title>
  <style>
    /* Standalone compiled Tailwind stylesheet */
    ${REPORT_COMPILED_CSS}

    /* Print & Typography Standards */
    @page {
      size: A4 landscape;
      margin: 10mm 10mm 10mm 10mm;
    }
    @page :first {
      margin: 8mm 10mm 8mm 10mm;
    }
    * {
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
      box-sizing: border-box !important;
    }
    html, body {
      margin: 0;
      padding: 0;
      background-color: #ffffff !important;
      color: #0f172a !important;
      font-family: Arial, Helvetica, "Nimbus Sans L", sans-serif !important;
      -webkit-font-smoothing: antialiased;
    }
    .font-mono, code, pre, kbd, samp {
      font-family: Consolas, "Courier New", Courier, monospace !important;
    }
    #print-all-tabs {
      display: block !important;
      width: 100% !important;
    }
    .print-page-container {
      page-break-before: always;
      break-before: page;
      box-sizing: border-box;
      width: 100%;
    }
    table {
      border-collapse: collapse;
      width: 100%;
    }
    tr {
      page-break-inside: avoid;
      break-inside: avoid;
    }
    thead {
      display: table-header-group;
    }
    tfoot {
      display: table-footer-group;
    }

    /* Universal High-Contrast Technical Document Zebra Striping */
    table tbody tr:nth-child(even):not([class*="bg-amber"]):not([class*="bg-sky"]):not([class*="bg-yellow"]) {
      background-color: #f1f5f9 !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    table tbody tr:nth-child(even):not([class*="bg-amber"]):not([class*="bg-sky"]):not([class*="bg-yellow"]) td {
      background-color: #f1f5f9 !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    table tbody tr:nth-child(odd):not([class*="bg-amber"]):not([class*="bg-sky"]):not([class*="bg-yellow"]) {
      background-color: #ffffff !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    table tbody tr:nth-child(odd):not([class*="bg-amber"]):not([class*="bg-sky"]):not([class*="bg-yellow"]) td {
      background-color: #ffffff !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    table tbody tr.bg-slate-100 td,
    table tbody tr[class*="bg-slate-100"] td {
      background-color: #f1f5f9 !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    table tbody tr[class*="bg-amber"] td {
      background-color: #fef3c7 !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    table tbody tr[class*="bg-sky"] td {
      background-color: #f0f9ff !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    button:not(td *):not(th *),
    [role="button"]:not(td *):not(th *),
    input[type="button"] {
      display: none !important;
    }
    td [role="button"], th [role="button"], .group\\/cell, .traceable-cell {
      display: inline-block !important;
      position: static !important;
      cursor: default !important;
      user-select: text !important;
      background: transparent !important;
      box-shadow: none !important;
    }
    .group\\/cell::after, td [role="button"]::after, th [role="button"]::after, [class*="after:content-['fx']"]::after {
      display: none !important;
      content: none !important;
    }
    .report-header img,
    .cover-page img {
      max-height: 44px !important;
      max-width: 150px !important;
      width: auto !important;
      height: auto !important;
      object-fit: contain !important;
    }
    ${isTrial ? `
    /* Free Trial Copy-Protection */
    *, html, body, div, table, tr, td, th, p, span, h1, h2, h3 {
      user-select: none !important;
      -webkit-user-select: none !important;
    }
    /* Free Trial Repeating Watermark */
    .trial-watermark-overlay {
      position: fixed;
      top: 0;
      left: 0;
      width: 100vw;
      height: 100vh;
      pointer-events: none;
      z-index: 99999;
      display: flex;
      flex-direction: column;
      justify-content: space-around;
      align-items: center;
      opacity: 0.13;
      overflow: hidden;
    }
    .trial-watermark-line {
      font-size: 34px;
      font-weight: 900;
      letter-spacing: 5px;
      color: #dc2626;
      transform: rotate(-25deg);
      white-space: nowrap;
      text-transform: uppercase;
      font-family: Arial, Helvetica, sans-serif;
    }
    ` : ''}
  </style>
</head>
<body>
  ${isTrial ? `
  <div class="trial-watermark-overlay" aria-hidden="true">
    <div class="trial-watermark-line">PROCAL FREE TRIAL — NOT FOR CONSTRUCTION</div>
    <div class="trial-watermark-line">EVALUATION ONLY — NOT FOR CONSTRUCTION</div>
    <div class="trial-watermark-line">PROCAL FREE TRIAL — NOT FOR CONSTRUCTION</div>
    <div class="trial-watermark-line">EVALUATION ONLY — NOT FOR CONSTRUCTION</div>
  </div>
  ` : ''}
  <div class="report-root w-full bg-white text-slate-900">
    ${markup}
  </div>
</body>
</html>`;
}

function escapeXml(unsafe: string): string {
  return unsafe.replace(/[<>&'"]/g, (c) => {
    switch (c) {
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '&': return '&amp;';
      case '\'': return '&apos;';
      case '"': return '&quot;';
      default: return c;
    }
  });
}
