'use client';
/* eslint-disable @typescript-eslint/no-unused-vars, react-hooks/set-state-in-effect */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useProject } from '@/context/ProjectContext';
import { useUser } from '@/context/UserContext';
import { useTranslation } from '@/i18n';
import { Building2, Plus, Trash2, ArrowRight, ArrowLeft, Wallet, Search, ChevronLeft, ChevronRight, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { COUNTRY_DEFAULTS } from '@/lib/country-defaults';

interface Project {
  id: string;
  name: string;
  client: string;
  consultant: string;
  contractor: string;
  location: string;
  engineer: string;
  preferredManufacturer: string;
  isTrial?: boolean;
  buildings: { id: string; name: string; floors: number }[];
}

const DEFAULT_PROJECT_FORM = {
  name: '',
  client: '',
  consultant: '',
  contractor: '',
  location: '',
  engineer: '',
  country: 'Syria',
  voltage: '400',
  frequency: '50',
  powerFactor: '0.85',
  maxDemandFactor: '0.8',
  calculationStandard: 'IEC',
  seedDefaults: false,
};

export default function ProjectsPage() {
  const router = useRouter();
  const { selectProject, refreshProjects } = useProject();
  const { user, refreshUser } = useUser();
  const { t, isRtl } = useTranslation();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [showNew, setShowNew] = useState(false);
  const [form, setForm] = useState(DEFAULT_PROJECT_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Pagination & Search States
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const pageSize = 12;

  // CQ-C proactive gate: a non-admin with zero project credits can't create —
  // route them to buy (Track 4 /billing). Admins bypass the credit gate
  // server-side, so they always see "New Project". The race (form open at 1
  // credit, spent elsewhere, then submit → 402) is handled by the branched else
  // in handleCreate; this gate only hides creation when credits are already 0.
  const isEligibleForTrial = user != null && user.role !== 'ADMIN' && user.credits < 1 && !user.hasUsedTrial;
  const isZeroCredits = user != null && user.role !== 'ADMIN' && user.credits < 1 && !isEligibleForTrial;

  const loadProjects = (targetPage = page, searchVal = search) => {
    setLoading(true);
    const params = new URLSearchParams();
    params.set('page', String(targetPage));
    params.set('limit', String(pageSize));
    if (searchVal.trim()) {
      params.set('search', searchVal.trim());
    }

    fetch(`/api/projects?${params.toString()}`)
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data)) {
          setProjects(data);
          setTotalCount(data.length);
          setTotalPages(1);
        } else {
          setProjects(data.projects ?? []);
          setTotalCount(data.total ?? data.totalCount ?? (data.projects?.length || 0));
          setTotalPages(data.totalPages ?? 1);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadProjects(1, '');
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;

    const v = parseFloat(form.voltage);
    const f = parseFloat(form.frequency);
    const pf = parseFloat(form.powerFactor);
    if (isNaN(v) || v < 100 || v > 1000) {
      setFormError('Voltage must be between 100 V and 1000 V');
      return;
    }
    if (isNaN(f) || f < 45 || f > 65) {
      setFormError('Frequency must be between 45 Hz and 65 Hz');
      return;
    }
    if (isNaN(pf) || pf < 0.10 || pf > 1.00) {
      setFormError('Power Factor must be between 0.10 and 1.00');
      return;
    }

    setFormError('');
    setSaving(true);
    try {
      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      if (res.ok) {
        const project = await res.json();
        await refreshUser();
        selectProject(project.id);
        setShowNew(false);
        setForm(DEFAULT_PROJECT_FORM);
        loadProjects();
        refreshProjects?.();
      } else if (res.status === 402) {
        // CQ-A self-heal: credit gate tripped server-side (the proactive gate
        // race window). Refresh the shared user so the gate reflects server
        // truth, then send them to buy. The 402 returned before the decrement
        // transaction, so no credit was lost.
        await refreshUser();
        router.push('/billing');
      } else {
        const data = await res.json().catch(() => ({}));
        setFormError(data?.error || 'Could not create the project. Please try again.');
      }
    } catch (err) {
      console.error(err);
      setFormError('Unable to reach the server. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const STANDARDS = [
    { value: 'IEC', label: 'IEC 60364 (EN)' },
    { value: 'NEMA', label: 'NEC / NEMA (US)' },
  ];

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this project and all its data?')) return;
    await fetch(`/api/projects/${id}`, { method: 'DELETE' });
    loadProjects();
    refreshProjects?.();
  };

  const handleSelect = (id: string) => {
    selectProject(id);
    router.push(`/projects/${id}`);
  };

  return (
    <div className="p-3 sm:p-5 space-y-6 w-full max-w-[1680px] mx-auto min-h-[80vh]">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[var(--foreground-color,#f8fafc)] tracking-tight">{t('projects.title', 'Projects')}</h1>
          <p className="text-sm text-[var(--table-header-color,#9ca3af)] mt-1">{t('projects.subtitle', 'Manage your electrical design projects')}</p>
        </div>
        {isEligibleForTrial ? (
          <Button
            onClick={() => setShowNew(!showNew)}
            variant="glow"
            className="gap-2 text-white-force bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500 cursor-pointer"
            title="Start your 1 free trial project"
          >
            <Sparkles className="w-4 h-4 text-amber-300" />
            <span>Start Free Trial Project</span>
          </Button>
        ) : isZeroCredits ? (
          <Button
            asChild
            variant="glow"
            className="gap-2 text-white-force cursor-pointer"
            title="You have no project credits — request more"
          >
            <Link href="/billing">
              <Wallet className="w-4 h-4" />
              {t('projects.getCredits', 'Get credits to create a project')}
            </Link>
          </Button>
        ) : (
          <Button
            onClick={() => setShowNew(!showNew)}
            variant="glow"
            className="gap-2 text-white-force cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {t('projects.newProject', 'New Project')}
          </Button>
        )}
      </div>

      {/* Free Trial Eligibility Notice */}
      {isEligibleForTrial && !showNew && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
          <div className="flex items-center gap-3">
            <Sparkles size={18} className="flex-shrink-0 text-amber-400" />
            <span className="text-amber-200">
              Welcome to ProCal! You have <strong>1 Free Trial Project</strong> available (1 building, up to 2 floors).
            </span>
          </div>
          <button
            onClick={() => setShowNew(true)}
            className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
          >
            Start Free Trial →
          </button>
        </div>
      )}

      {/* Zero-credit notice — sits above the list, mirrors the button swap */}
      {isZeroCredits && !showNew && (
        <div className="flex items-center gap-3 rounded-xl border border-orange-800/60 bg-orange-900/15 px-4 py-3 text-sm">
          <Wallet size={16} className="flex-shrink-0 text-orange-400" />
          <span className="text-orange-200">
            {t('projects.noCreditsNotice', 'You have no project credits left. Request more to create a new project.')}
          </span>
          <Link href="/billing" className="ms-auto font-semibold text-orange-300 hover:text-orange-200 transition-colors">
            {t('projects.requestCredits', 'Request credits →')}
          </Link>
        </div>
      )}

      {/* New Project Form */}
      {showNew && (
        <form onSubmit={handleCreate} className="rounded-xl border border-gray-800 bg-gray-900/60 p-5 space-y-4">
          <h3 className="text-sm font-semibold text-gray-300 uppercase tracking-wider">
            {isEligibleForTrial ? 'Create Free Trial Project' : t('projects.newProject', 'New Project')}
          </h3>
          {isEligibleForTrial && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200 font-mono">
              <Sparkles size={14} className="text-amber-400 shrink-0" />
              <span>Free Trial Mode: Limited to 1 building and up to 2 floors. Upgrade anytime to lift all limits.</span>
            </div>
          )}
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-gray-400 mb-1">{t('projects.projectName', 'Project Name *')}</label>
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="dense-input w-full rounded"
                placeholder={t('projects.projectNamePlaceholder', 'e.g. Marina Residence')}
                required
              />
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">{t('projects.client', 'Client')}</label>
              <input value={form.client} onChange={(e) => setForm({ ...form, client: e.target.value })} className="dense-input w-full rounded" />
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">{t('projects.consultant', 'Consultant')}</label>
              <input value={form.consultant} onChange={(e) => setForm({ ...form, consultant: e.target.value })} className="dense-input w-full rounded" />
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">{t('projects.contractor', 'Contractor')}</label>
              <input value={form.contractor} onChange={(e) => setForm({ ...form, contractor: e.target.value })} className="dense-input w-full rounded" />
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">{t('projects.location', 'Location')}</label>
              <input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} className="dense-input w-full rounded" />
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">{t('projects.engineer', 'Engineer')}</label>
              <input value={form.engineer} onChange={(e) => setForm({ ...form, engineer: e.target.value })} className="dense-input w-full rounded" />
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">{t('projects.country', 'Country *')}</label>
              <select
                value={form.country}
                onChange={(e) => {
                  const country = e.target.value;
                  const defaults = COUNTRY_DEFAULTS[country];
                  setForm({
                    ...form,
                    country,
                    voltage: String(defaults?.voltage || 400),
                    frequency: String(defaults?.frequency || 50),
                    powerFactor: String(defaults?.powerFactor || 0.85),
                  });
                }}
                className="dense-input w-full rounded"
                required
              >
                {Object.keys(COUNTRY_DEFAULTS).map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">{t('common.voltage', 'Voltage (V)')}</label>
              <input
                type="number"
                min="100"
                max="1000"
                step="1"
                value={form.voltage}
                onChange={(e) => setForm({ ...form, voltage: e.target.value })}
                className="dense-input w-full rounded"
                required
              />
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">{t('common.frequency', 'Frequency (Hz)')}</label>
              <input
                type="number"
                min="45"
                max="65"
                step="1"
                value={form.frequency}
                onChange={(e) => setForm({ ...form, frequency: e.target.value })}
                className="dense-input w-full rounded"
                required
              />
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">{t('common.powerFactor', 'Power Factor')}</label>
              <input
                type="number"
                min="0.10"
                max="1.00"
                step="0.01"
                value={form.powerFactor}
                onChange={(e) => setForm({ ...form, powerFactor: e.target.value })}
                className="dense-input w-full rounded"
                required
              />
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">{t('common.standard', 'Calculation Standard')}</label>
              <select
                value={form.calculationStandard}
                onChange={(e) => setForm({ ...form, calculationStandard: e.target.value })}
                className="dense-input w-full rounded"
              >
                {STANDARDS.map((s) => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="pt-1">
            <label className="flex items-center gap-2 text-xs text-gray-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={form.seedDefaults}
                onChange={(e) => setForm({ ...form, seedDefaults: e.target.checked })}
                className="rounded border-gray-700 bg-gray-800 text-orange-600 focus:ring-orange-500 w-4 h-4 cursor-pointer"
              />
              <span>{t('projects.seedDefaults', 'Populate default apartment templates and standard service loads')}</span>
            </label>
          </div>
          {formError && (
            <div role="alert" className="rounded-lg border border-red-800/60 bg-red-900/20 px-3 py-2 text-sm text-red-300">
              {formError}
            </div>
          )}
          <div className="flex gap-2">
            <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-sm font-semibold disabled:opacity-50">
              {saving ? t('common.saving', 'Creating…') : t('projects.createProject', 'Create Project')}
            </button>
            <button type="button" onClick={() => { setShowNew(false); setFormError(''); }} className="px-4 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm">
              {t('common.cancel', 'Cancel')}
            </button>
          </div>
        </form>
      )}

      {/* Search and Summary Bar */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              const val = e.target.value;
              setSearch(val);
              setPage(1);
              loadProjects(1, val);
            }}
            placeholder={t('projects.searchPlaceholder', 'Search projects by name, client, location…')}
            className="w-full pl-9 pr-4 py-2 text-sm rounded-lg border border-[var(--border-color,#1f2937)] bg-[var(--card-bg,#0b0f19)] text-[var(--foreground-color,#f8fafc)] placeholder-gray-500 focus:outline-none focus:border-orange-500 transition-colors"
          />
        </div>
        {totalCount > 0 && (
          <span className="text-xs text-[var(--table-header-color,#9ca3af)] self-center">
            {totalCount} {totalCount === 1 ? t('projects.singleProject', 'project') : t('projects.multipleProjects', 'projects')}
          </span>
        )}
      </div>

      {/* Projects List */}
      {loading ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading projects">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="flex items-center gap-4 rounded-xl border border-gray-800/80 bg-gray-900/40 p-4 animate-pulse"
            >
              <div className="w-10 h-10 rounded-lg bg-slate-800 shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="h-4 bg-slate-800 rounded w-1/3" />
                <div className="h-3 bg-slate-800/60 rounded w-1/4" />
              </div>
              <div className="w-20 h-8 bg-slate-800 rounded-lg shrink-0" />
            </div>
          ))}
        </div>
      ) : projects.length === 0 ? (
        <div className="text-center py-16 rounded-xl border border-[var(--border-color,#1f2937)] bg-[var(--card-bg,#0b0f19)]">
          <Building2 size={40} className="mx-auto text-[var(--table-header-color,#9ca3af)] mb-3" />
          <p className="text-[var(--table-header-color,#9ca3af)]">
            {search.trim()
              ? t('projects.noSearchResults', `No projects found matching "${search}"`)
              : t('projects.noProjectsPrompt', 'No projects yet. Create one to get started.')}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-3">
            {projects.map((proj) => (
              <div
                key={proj.id}
                className="flex items-center gap-4 rounded-xl border border-[var(--border-color,#1f2937)] bg-[var(--card-bg,#0b0f19)] p-4 hover:border-orange-500/40 transition-all group"
              >
                <div className="w-10 h-10 rounded-lg bg-orange-500/10 border border-orange-500/30 flex items-center justify-center flex-shrink-0">
                  <Building2 size={18} className="text-orange-600 dark:text-orange-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold text-[var(--foreground-color,#f8fafc)] group-hover:text-orange-600 dark:group-hover:text-orange-400 truncate transition-colors">
                      {proj.name}
                    </p>
                    {proj.isTrial && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-500/15 text-amber-500 border border-amber-500/30 shrink-0">
                        Trial
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--table-header-color,#9ca3af)] truncate font-medium mt-0.5">
                    {proj.client || '—'} · {proj.location || '—'} · {proj.buildings.length} {t('calculator.buildingsCount', 'buildings')}
                  </p>
                </div>
                <button
                  onClick={() => handleSelect(proj.id)}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-orange-500/60 dark:border-orange-500/40 bg-orange-500/10 dark:bg-orange-500/15 hover:bg-orange-600 dark:hover:bg-orange-500 text-sm font-semibold text-[var(--foreground-color,#f8fafc)] hover:!text-white hover:border-orange-600 transition-all shadow-xs group/btn cursor-pointer"
                >
                  <span>{t('common.open', 'Open')}</span>
                  {isRtl ? (
                    <ArrowLeft size={14} className="text-orange-600 dark:text-orange-400 group-hover/btn:!text-white group-hover/btn:-translate-x-0.5 transition-transform" />
                  ) : (
                    <ArrowRight size={14} className="text-orange-600 dark:text-orange-400 group-hover/btn:!text-white group-hover/btn:translate-x-0.5 transition-transform" />
                  )}
                </button>
                <button
                  onClick={() => handleDelete(proj.id)}
                  className="p-1.5 rounded-lg text-[var(--table-header-color,#9ca3af)] hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
                  title={t('common.delete', 'Delete project')}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-4 border-t border-[var(--border-color,#1f2937)]">
              <p className="text-xs text-[var(--table-header-color,#9ca3af)]">
                {t('projects.pageIndicator', `Page ${page} of ${totalPages}`)} ({totalCount} {t('projects.total', 'total')})
              </p>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1 || loading}
                  onClick={() => {
                    const prev = Math.max(1, page - 1);
                    setPage(prev);
                    loadProjects(prev, search);
                  }}
                  className="gap-1 text-xs"
                >
                  {isRtl ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
                  {t('common.prev', 'Previous')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages || loading}
                  onClick={() => {
                    const next = Math.min(totalPages, page + 1);
                    setPage(next);
                    loadProjects(next, search);
                  }}
                  className="gap-1 text-xs"
                >
                  {t('common.next', 'Next')}
                  {isRtl ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
