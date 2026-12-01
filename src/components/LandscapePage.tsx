import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Loader2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { ACTIVE_STATUSES, PFM_MODALITY_ORDER } from '../lib/trialFilters';

// Trial landscape: a CRO's view of the registry. Where new studies are
// starting, which active studies reach primary completion soon (the point a
// sponsor plans its next study), and which industry sponsors carry the most
// active work. Every figure comes from pfm_overview() on the latest complete
// registry snapshot; nothing here is estimated or modelled.

type Ridge = { modality: string; month: string; n: number };
type Readout = { nct_id: string; study_title: string; sponsor_name: string; modality: string; phase_group: string; overall_status: string; study_start_date: string | null; primary_completion_date: string; source_url: string | null };
type Sponsor = { sponsor_name: string; active: number; starts12: number; due12: number; late: number; top_modality: string | null };
type Overview = {
  snapshot_week: string; today: string; last18_from: string; cur_month: string;
  active_total: number; active_industry: number; industry_sponsors_active: number;
  starts_last12: number; starts_prior12: number; due12: number; due12_industry: number;
  ridge: Ridge[]; due_by_month: { month: string; industry: number; other: number }[];
  readouts: Readout[]; sponsors: Sponsor[];
};
type Study = { nct_id: string; study_title: string; modality: string; phase: string | null; overall_status: string; study_start_date: string | null; primary_completion_date: string | null; source_url: string | null };

// Light palette. Gold marks the thing that matters; three modality families
// carry the ridgeline and are labelled directly.
const GOLD = '#a27c08';
const FAMILY: Record<string, { name: string; color: string }> = {
  'Cell therapy': { name: 'Cell and gene therapy', color: '#b8890a' },
  'AAV & viral vector gene therapy': { name: 'Cell and gene therapy', color: '#b8890a' },
  'mAb & large-molecule biologic': { name: 'Biologics', color: '#0270e0' },
  'Checkpoint inhibitor / IO': { name: 'Biologics', color: '#0270e0' },
  'Antibody-drug conjugate': { name: 'Biologics', color: '#0270e0' },
  'Biosimilar': { name: 'Biologics', color: '#0270e0' },
  'Small molecule targeted therapy': { name: 'Targeted chemistry', color: '#013c6f' },
  'Radiopharmaceutical': { name: 'Targeted chemistry', color: '#013c6f' },
  'Peptide & oligonucleotide': { name: 'Targeted chemistry', color: '#013c6f' },
};
const FAMILY_ORDER = ['Cell and gene therapy', 'Biologics', 'Targeted chemistry'];
const SHORT: Record<string, string> = {
  'AAV & viral vector gene therapy': 'AAV & viral vector', 'mAb & large-molecule biologic': 'mAb & large molecule',
  'Small molecule targeted therapy': 'Small molecule', 'Checkpoint inhibitor / IO': 'Checkpoint / IO', 'Peptide & oligonucleotide': 'Peptide & oligo',
};
const short = (m: string) => SHORT[m] ?? m;
const STATUS: Record<string, string> = { RECRUITING: 'Recruiting', NOT_YET_RECRUITING: 'Not yet recruiting', ENROLLING_BY_INVITATION: 'By invitation', ACTIVE_NOT_RECRUITING: 'Active, not recruiting' };
const PHASE: Record<string, string> = { EARLY_PHASE1: 'Phase 1', PHASE1: 'Phase 1', 'PHASE1, PHASE2': 'Phase 1/2', PHASE2: 'Phase 2', 'PHASE2, PHASE3': 'Phase 2/3', PHASE3: 'Phase 3', PHASE4: 'Phase 4' };

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const n0 = (v: number) => v.toLocaleString('en-US');
const ym = (iso: string) => { const [y, m] = iso.split('-').map(Number); return { y, m }; };
const monthLabel = (key: string) => { const { y, m } = ym(key); return `${MON[m - 1]} ${String(y).slice(2)}`; };
const day = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${MON[m - 1]} ${y}`; };
const toDate = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d || 1); };
function monthsFrom(startIso: string, count: number) {
  const { y, m } = ym(startIso);
  return Array.from({ length: count }, (_, i) => { const d = new Date(y, m - 1 + i, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; });
}

const card = 'rounded-2xl border border-slate-900/[0.08] bg-white p-5 sm:p-6';
const corner = 'inline-block h-2.5 w-2.5 shrink-0 [clip-path:polygon(0_0,100%_0,0_100%)]';

export function LandscapePage() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sponsor, setSponsor] = useState<string | null>(null);

  useEffect(() => {
    supabase.rpc('pfm_overview').then(({ data: d, error: e }) => { if (e) setError(e.message); else setData(d as Overview); });
  }, []);

  if (error) return <div className={card}><p className="text-sm text-red-800">Could not load the trial landscape: {error}</p></div>;
  if (!data) return <div className="flex items-center gap-2 p-8 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Loading trial landscape</div>;

  const startsDelta = data.starts_prior12 ? data.starts_last12 / data.starts_prior12 - 1 : 0;

  return (
    <div className="space-y-4">
      <header className="grid gap-6 pb-4 xl:grid-cols-[5fr_7fr] xl:items-end">
        <div>
          <p className="font-mono text-xs text-slate-500">Trial landscape · registry snapshot {data.snapshot_week} · active studies with a U.S. site in the nine PFM modalities</p>
          <h1 className="mt-3 max-w-[22ch] text-3xl font-medium leading-tight tracking-[-0.02em] text-slate-900">
            <span style={{ color: GOLD }}>{n0(data.due12)}</span> active studies reach primary completion in the next 12 months
          </h1>
          <p className="mt-3 max-w-[60ch] text-sm leading-6 text-slate-600">
            Across {n0(data.active_total)} active studies with at least one U.S. site, in the nine PFM modalities. Completed studies and other therapy types are not counted. {n0(data.due12_industry)} of those reaching primary completion are industry sponsored, the point where a sponsor is planning its next study.
          </p>
        </div>
        <div className="grid grid-cols-2 border-t border-slate-900/[0.08] sm:grid-cols-4">
          <Fig label="Active studies" value={n0(data.active_total)} note={`${n0(data.active_industry)} industry sponsored`} />
          <Fig label="Study starts, last 12 months" value={n0(data.starts_last12)} note={`${startsDelta >= 0 ? '+' : ''}${(startsDelta * 100).toFixed(1)}% vs prior 12 months`} tone={startsDelta >= 0 ? 'up' : 'down'} />
          <Fig label="Primary completion, next 12 months" value={n0(data.due12)} note={`${n0(data.due12_industry)} industry sponsored`} gold />
          <Fig label="Industry sponsors" value={n0(data.industry_sponsors_active)} note="with at least one active study" />
        </div>
      </header>

      <Ridgeline data={data} />

      <div className="grid gap-4 xl:grid-cols-12">
        <section className={`${card} xl:col-span-5`}>
          <h2 className="text-[15px] font-medium text-slate-900">Industry readouts in the next 6 months</h2>
          <p className="mt-1 text-sm leading-6 text-slate-600">Phase 1/2 to 2/3 industry studies reaching primary completion soonest. Sponsors here are planning the next phase.</p>
          <Readouts rows={data.readouts} onSponsor={setSponsor} />
        </section>
        <section className={`${card} xl:col-span-7`}>
          <h2 className="text-[15px] font-medium text-slate-900">Primary completions by month</h2>
          <p className="mt-1 text-sm leading-6 text-slate-600">Active studies by registered primary completion date, next 12 months. Gold is industry sponsored.</p>
          <DueBars rows={data.due_by_month} start={data.cur_month} />
        </section>
      </div>

      <Sponsors rows={data.sponsors} selected={sponsor} onSelect={setSponsor} />
      {sponsor && <SponsorTimeline sponsor={sponsor} week={data.snapshot_week} today={data.today} onClose={() => setSponsor(null)} />}

      <section className="border-t border-slate-900/[0.08] pt-5 text-xs leading-5 text-slate-500">
        <p className="font-mono text-slate-600">Notes</p>
        <ul className="mt-2 max-w-[110ch] list-disc space-y-1 pl-4">
          <li>Source: ClinicalTrials.gov, registry snapshot {data.snapshot_week}. Only studies classed into the nine PFM modalities are counted, the same scope as Trials and Market intelligence. The snapshot covers studies with at least one U.S. site that match the tracker's therapy search terms. Active means recruiting, not yet recruiting, enrolling by invitation, or active but not recruiting.</li>
          <li>Active means recruiting, not yet recruiting, enrolling by invitation, or active and no longer recruiting.</li>
          <li>Primary completion dates are as registered and are often the sponsor's estimate. Months are full calendar months, Eastern time.</li>
          <li>Study starts compare the 12 full months to {monthLabel(data.cur_month.slice(0, 7))} with the 12 months before.</li>
          <li>The registry does not report enrollment against plan, so this page shows the landscape around a study, not how one is performing.</li>
        </ul>
      </section>
    </div>
  );
}

function Fig({ label, value, note, gold, tone }: { label: string; value: string; note: string; gold?: boolean; tone?: 'up' | 'down' }) {
  return (
    <div className="py-4 pr-4 [&:nth-child(n+2)]:sm:border-l [&:nth-child(n+2)]:sm:pl-4 border-slate-900/[0.08]">
      <div className="text-[13px] leading-5 text-slate-600">{label}</div>
      <div className="my-2 text-[32px] font-medium leading-none tracking-[-0.02em] tabular-nums" style={{ color: gold ? GOLD : undefined }}>{value}</div>
      <div className={`font-mono text-xs ${tone === 'up' ? 'text-emerald-700' : tone === 'down' ? 'text-red-700' : 'text-slate-500'}`}>{note}</div>
    </div>
  );
}

/* ---------------- Ridgeline: monthly study starts, one ridge per modality ---------------- */

function pchip(ys: number[]) {
  const n = ys.length, d: number[] = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) d[i] = ys[i + 1] - ys[i];
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]);
  return (x: number) => {
    const i = Math.min(n - 2, Math.max(0, Math.floor(x))), t = x - i, t2 = t * t, t3 = t2 * t;
    return Math.max(0, (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * m[i + 1]);
  };
}

function Ridgeline({ data }: { data: Overview }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(900);
  const [idx, setIdx] = useState<number | null>(null);
  const [row, setRow] = useState<number | null>(null);
  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(300, e.contentRect.width)));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);

  const months = useMemo(() => monthsFrom(data.last18_from, 18), [data.last18_from]);
  const rows = useMemo(() => {
    const look = new Map(data.ridge.map((r) => [`${r.modality}|${r.month}`, r.n]));
    return PFM_MODALITY_ORDER.map((m) => ({ name: m, fam: FAMILY[m], data: months.map((k) => look.get(`${m}|${k}`) ?? 0) }))
      .sort((a, b) => FAMILY_ORDER.indexOf(a.fam.name) - FAMILY_ORDER.indexOf(b.fam.name) || Math.max(...b.data) - Math.max(...a.data));
  }, [data.ridge, months]);

  const narrow = w < 640, N = months.length;
  const padL = narrow ? 92 : 156, padR = 16, padT = 8, axisH = 28, gap = narrow ? 30 : 38;
  const maxV = Math.max(1, ...rows.flatMap((r) => r.data)), amp = gap * 3.4, k = amp / maxV;
  const H = padT + amp + (rows.length - 1) * gap + axisH;
  const x = (i: number) => padL + ((w - padL - padR) * i) / (N - 1);
  const y0 = (r: number) => padT + amp + r * gap;
  const peak = rows.map((r) => ({ r, v: Math.max(...r.data) })).sort((a, b) => b.v - a.v)[0];

  const paths = rows.map((r, ri) => {
    const f = pchip(r.data), base = y0(ri);
    let line = '';
    for (let px = x(0), j = 0; px <= x(N - 1) + 0.01; px += 4, j++) {
      const v = f(((px - padL) / (w - padL - padR)) * (N - 1));
      line += `${j ? 'L' : 'M'}${px.toFixed(1)} ${(base - v * k).toFixed(1)}`;
    }
    return { line, area: `${line}L${x(N - 1).toFixed(1)} ${base}L${x(0).toFixed(1)} ${base}Z`, base };
  });

  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    const b = e.currentTarget.getBoundingClientRect(), sx = ((e.clientX - b.left) / b.width) * w, sy = ((e.clientY - b.top) / b.height) * H;
    if (sx < padL - 12) { setIdx(null); setRow(null); return; }
    const i = Math.max(0, Math.min(N - 1, Math.round(((sx - padL) / (w - padL - padR)) * (N - 1))));
    let hit: number | null = null;
    for (let ri = rows.length - 1; ri >= 0; ri--) { const top = y0(ri) - rows[ri].data[i] * k; if (sy <= y0(ri) + 2 && sy >= top - 6) { hit = ri; break; } }
    setIdx(i); setRow(hit);
  }

  const tipLeft = idx === null ? 0 : (x(idx) / w) * 100;
  const total = idx === null ? 0 : rows.reduce((a, r) => a + r.data[idx], 0);

  return (
    <section className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-medium text-slate-900">New studies starting each month, by modality</h2>
          <p className="mt-1 max-w-[80ch] text-sm leading-6 text-slate-600">
            {monthLabel(months[0])} to {monthLabel(months[N - 1])}. Each ridge sits on its own baseline and all share one scale.
            {peak && ` The tallest month is ${short(peak.r.name)} with ${peak.v} starts in ${monthLabel(months[peak.r.data.indexOf(peak.v)])}.`}
          </p>
        </div>
      </div>
      <div ref={box} className="relative mt-4">
        <svg viewBox={`0 0 ${w} ${H}`} height={H} width="100%" className="block overflow-visible outline-none" tabIndex={0}
          role="img" aria-label={`Ridgeline of monthly study starts for each of nine modalities, ${monthLabel(months[0])} to ${monthLabel(months[N - 1])}. Use the left and right arrow keys to read each month.`}
          onPointerMove={onMove} onPointerLeave={() => { setIdx(null); setRow(null); }} onBlur={() => setIdx(null)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') { setIdx(null); return; }
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
            e.preventDefault(); setRow(null);
            setIdx((c) => Math.max(0, Math.min(N - 1, (c ?? N - 1) + (e.key === 'ArrowRight' ? 1 : -1))));
          }}>
          <defs>
            {rows.map((r, ri) => (
              <linearGradient key={ri} id={`rgl${ri}`} gradientUnits="userSpaceOnUse" x1="0" y1={y0(ri) - amp} x2="0" y2={y0(ri)}>
                <stop offset="0" stopColor={r.fam.color} stopOpacity=".38" />
                <stop offset=".6" stopColor={r.fam.color} stopOpacity=".12" />
                <stop offset="1" stopColor={r.fam.color} stopOpacity=".03" />
              </linearGradient>
            ))}
          </defs>
          {rows.map((r, ri) => (
            <g key={r.name} style={{ opacity: row !== null && row !== ri ? 0.25 : 1, transition: 'opacity .18s' }}>
              <path d={paths[ri].area} fill="#fff" opacity=".94" />
              <path d={paths[ri].area} fill={`url(#rgl${ri})`} />
              <path d={paths[ri].line} stroke={r.fam.color} strokeWidth="1.75" fill="none" strokeLinejoin="round" />
              <line x1={padL - 8} x2={w - padR} y1={paths[ri].base} y2={paths[ri].base} stroke="rgba(15,23,42,.1)" />
              <text x="0" y={paths[ri].base - 4} className="fill-slate-600" style={{ font: `${narrow ? 10 : 12}px var(--font-sans)` }}>{short(r.name)}</text>
            </g>
          ))}
          {months.map((m, i) => (i % (narrow ? 3 : 2) === (N - 1) % (narrow ? 3 : 2) ? (
            <text key={m} x={x(i)} y={H - 8} textAnchor="middle" className="fill-slate-500" style={{ font: '11px var(--font-mono)' }}>{monthLabel(m)}</text>
          ) : null))}
          {idx !== null && (
            <g>
              <line x1={x(idx)} x2={x(idx)} y1={padT} y2={H - axisH} stroke="#0f172a" strokeOpacity=".4" />
              {rows.map((r, ri) => <circle key={ri} cx={x(idx)} cy={y0(ri) - r.data[idx] * k} r="3" fill="#fff" stroke={r.fam.color} strokeWidth="1.5" />)}
            </g>
          )}
        </svg>
        {idx !== null && (
          <div className="pointer-events-none absolute top-2 z-10 w-60 rounded-xl border border-slate-900/10 bg-white px-3 py-2.5 text-xs shadow-lg"
            style={tipLeft > 60 ? { right: `${100 - tipLeft + 2}%` } : { left: `${tipLeft + 2}%` }}>
            <div className="text-[13px] font-medium text-slate-900">{monthLabel(months[idx])} · {n0(total)} starts</div>
            <table className="mt-1 w-full">
              <tbody>
                {[...rows].sort((a, b) => b.data[idx] - a.data[idx]).map((r) => (
                  <tr key={r.name} className={rows[row ?? -1]?.name === r.name ? 'font-medium text-slate-900' : 'text-slate-600'}>
                    <td className="py-px"><i className="mr-1.5 inline-block h-0.5 w-2 align-middle" style={{ background: r.fam.color }} />{short(r.name)}</td>
                    <td className="py-px text-right font-mono tabular-nums">{r.data[idx]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px] text-slate-600">
        {FAMILY_ORDER.map((f) => (
          <span key={f} className="inline-flex items-center gap-2">
            <i className="h-0.5 w-4 rounded" style={{ background: Object.values(FAMILY).find((x) => x.name === f)?.color }} />{f}
          </span>
        ))}
        <span className="font-mono text-xs text-slate-500 sm:ml-auto">Hover or use arrow keys for exact values</span>
      </div>
    </section>
  );
}

/* ---------------- Readouts list ---------------- */

function Readouts({ rows, onSponsor }: { rows: Readout[]; onSponsor: (s: string) => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, 8);
  if (!rows.length) return <p className="mt-6 text-sm text-slate-500">No industry Phase 1/2 to 2/3 studies reach primary completion in the next 6 months.</p>;
  return (
    <div className="mt-4">
      {shown.map((r) => (
        <div key={r.nct_id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 border-t border-slate-900/[0.06] py-3 first:border-t-0 first:pt-0">
          <button onClick={() => onSponsor(r.sponsor_name)} className="truncate text-left text-sm font-medium text-slate-900 hover:text-teal-800" title={`Show ${r.sponsor_name}'s active studies`}>{r.sponsor_name}</button>
          <span className="flex items-center gap-1.5 font-mono text-[13px] tabular-nums text-slate-900"><i className={corner} style={{ background: GOLD }} />{day(r.primary_completion_date)}</span>
          <a href={r.source_url ?? `https://clinicaltrials.gov/study/${r.nct_id}`} target="_blank" rel="noreferrer" className="col-span-2 truncate text-[13px] text-slate-600 hover:text-slate-900">{r.study_title}</a>
          <span className="col-span-2 flex gap-3 font-mono text-xs text-slate-500"><span>{r.nct_id}</span><span>{r.phase_group}</span><span className="truncate">{short(r.modality)}</span></span>
        </div>
      ))}
      {rows.length > 8 && (
        <button onClick={() => setAll(!all)} className="mt-2 text-sm text-teal-800 hover:text-teal-900">
          {all ? 'Show fewer' : `Show all ${rows.length}${rows.length === 60 ? ' soonest' : ''}`}
        </button>
      )}
    </div>
  );
}

/* ---------------- Completions by month ---------------- */

function DueBars({ rows, start }: { rows: Overview['due_by_month']; start: string }) {
  const months = monthsFrom(start, 13);
  const look = new Map(rows.map((r) => [r.month, r]));
  const data = months.map((m) => ({ m, i: look.get(m)?.industry ?? 0, o: look.get(m)?.other ?? 0 })).filter((d, j) => j < 12 || d.i + d.o > 0);
  const max = Math.max(1, ...data.map((d) => d.i + d.o));
  const step = max > 150 ? 50 : max > 60 ? 20 : 10;
  const top = Math.ceil(max / step) * step;
  return (
    <div className="mt-5">
      <div className="relative flex h-64 items-end gap-1.5 border-b border-slate-900/10 pl-9 sm:gap-3">
        {Array.from({ length: top / step + 1 }, (_, i) => i * step).map((v) => (
          <div key={v} className="pointer-events-none absolute left-0 right-0 border-t border-dashed border-slate-900/[0.07]" style={{ bottom: `${(v / top) * 100}%` }}>
            <span className="absolute -top-2 left-0 font-mono text-[10px] text-slate-500">{v}</span>
          </div>
        ))}
        {data.map((d) => (
          <div key={d.m} className="group relative flex h-full flex-1 flex-col justify-end" title={`${monthLabel(d.m)}: ${d.i} industry, ${d.o} other sponsors`}>
            <div className="rounded-t-[3px] bg-slate-300" style={{ height: `${(d.o / top) * 100}%` }} />
            <div className="rounded-b-none" style={{ height: `${(d.i / top) * 100}%`, background: GOLD }} />
            <span className="absolute -top-5 left-1/2 hidden -translate-x-1/2 font-mono text-[11px] text-slate-900 group-hover:block">{d.i + d.o}</span>
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-1.5 pl-9 sm:gap-3">
        {data.map((d, j) => <span key={d.m} className={`flex-1 text-center font-mono text-[10px] text-slate-500 ${j % 2 ? 'hidden sm:block' : ''}`}>{monthLabel(d.m)}</span>)}
      </div>
      <div className="mt-4 flex gap-6 text-[13px] text-slate-600">
        <span className="inline-flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-sm" style={{ background: GOLD }} />Industry sponsored</span>
        <span className="inline-flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-sm bg-slate-300" />Academic, government and other</span>
      </div>
    </div>
  );
}

/* ---------------- Sponsors table ---------------- */

type SortKey = 'sponsor_name' | 'active' | 'starts12' | 'due12' | 'late';
function Sponsors({ rows, selected, onSelect }: { rows: Sponsor[]; selected: string | null; onSelect: (s: string) => void }) {
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: 'active', dir: -1 });
  const sorted = [...rows].sort((a, b) => (a[sort.k] > b[sort.k] ? 1 : a[sort.k] < b[sort.k] ? -1 : 0) * sort.dir || a.sponsor_name.localeCompare(b.sponsor_name));
  const max = Math.max(1, ...rows.map((r) => r.active));
  const head = (k: SortKey, label: string, num = true) => (
    <th className={`px-3 py-2 text-xs font-normal text-slate-500 ${num ? 'text-right' : 'text-left'}`} aria-sort={sort.k === k ? (sort.dir > 0 ? 'ascending' : 'descending') : undefined}>
      <button onClick={() => setSort({ k, dir: sort.k === k ? (-sort.dir as 1 | -1) : k === 'sponsor_name' ? 1 : -1 })} className="hover:text-slate-900">
        {label}{sort.k === k ? (sort.dir > 0 ? ' ↑' : ' ↓') : ''}
      </button>
    </th>
  );
  return (
    <section className={card}>
      <h2 className="text-[15px] font-medium text-slate-900">Industry sponsors by active studies</h2>
      <p className="mt-1 text-sm leading-6 text-slate-600">The {rows.length} industry sponsors with the most active studies in scope. Select a sponsor to see each study from start to primary completion.</p>
      <div className="mt-4 max-h-[520px] overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-white">
            <tr className="border-b border-slate-900/[0.08]">
              {head('sponsor_name', 'Sponsor', false)}
              {head('active', 'Active studies')}
              <th className="hidden px-3 py-2 text-left text-xs font-normal text-slate-500 md:table-cell">Leading modality</th>
              {head('starts12', 'Starts, 12 mo')}
              {head('due12', 'Completing, 12 mo')}
              {head('late', 'Phase 2/3 or 3')}
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={r.sponsor_name} tabIndex={0} onClick={() => onSelect(r.sponsor_name)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(r.sponsor_name); } }}
                className={`cursor-pointer border-b border-slate-900/[0.05] hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[-2px] focus-visible:outline-teal-700 ${selected === r.sponsor_name ? 'bg-slate-100' : ''}`}>
                <td className="px-3 py-2.5 text-slate-900">{r.sponsor_name}</td>
                <td className="px-3 py-2.5 text-right">
                  <span className="inline-flex items-center gap-2">
                    <span className="hidden h-1 rounded-full bg-slate-400 sm:inline-block" style={{ width: `${(r.active / max) * 80}px` }} />
                    <span className="font-mono tabular-nums">{r.active}</span>
                  </span>
                </td>
                <td className="hidden px-3 py-2.5 text-slate-600 md:table-cell">{r.top_modality ? short(r.top_modality) : ''}</td>
                <td className="px-3 py-2.5 text-right font-mono tabular-nums">{r.starts12}</td>
                <td className="px-3 py-2.5 text-right font-mono tabular-nums" style={{ color: r.due12 ? GOLD : undefined }}>{r.due12}</td>
                <td className="px-3 py-2.5 text-right font-mono tabular-nums">{r.late}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/* ---------------- Sponsor timeline ---------------- */

function SponsorTimeline({ sponsor, week, today, onClose }: { sponsor: string; week: string; today: string; onClose: () => void }) {
  const [studies, setStudies] = useState<Study[] | null>(null);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    setStudies(null);
    supabase.from('cgt_trial_market_snapshots')
      .select('nct_id, study_title, modality, phase, overall_status, study_start_date, primary_completion_date, source_url')
      .eq('snapshot_week', week).eq('sponsor_name', sponsor).in('overall_status', ACTIVE_STATUSES).in('modality', PFM_MODALITY_ORDER)
      .order('primary_completion_date', { ascending: true, nullsFirst: false }).limit(80)
      .then(({ data }) => { setStudies((data ?? []) as Study[]); requestAnimationFrame(() => ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })); });
  }, [sponsor, week]);

  const now = toDate(today);
  const t0 = new Date(now.getFullYear() - 3, 0, 1), t1 = new Date(now.getFullYear() + 4, 0, 1);
  const pos = (d: Date) => Math.max(0, Math.min(100, ((d.getTime() - t0.getTime()) / (t1.getTime() - t0.getTime())) * 100));
  const years = Array.from({ length: t1.getFullYear() - t0.getFullYear() }, (_, i) => t0.getFullYear() + i);

  return (
    <section ref={ref} className={`${card} scroll-mt-4`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-medium text-slate-900">{sponsor}: active studies</h2>
          <p className="mt-1 text-sm leading-6 text-slate-600">Bar runs from study start to registered primary completion. Gold corners are primary completion; the dark line is today.</p>
        </div>
        <button onClick={onClose} className="rounded-lg border border-slate-900/[0.12] px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100">Close</button>
      </div>
      {!studies ? <div className="flex items-center gap-2 py-8 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Loading studies</div> : (
        <div className="mt-5">
          <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-3 sm:grid-cols-[220px_minmax(0,1fr)]">
            <span />
            <div className="relative h-6">
              {years.map((y) => <span key={y} className="absolute -translate-x-1/2 font-mono text-[11px] text-slate-500" style={{ left: `${pos(new Date(y, 0, 1))}%` }}>{y}</span>)}
            </div>
          </div>
          {studies.map((s) => {
            const st = s.study_start_date ? toDate(s.study_start_date) : null, pc = s.primary_completion_date ? toDate(s.primary_completion_date) : null;
            const a = st ? pos(st) : null, b = pc ? pos(pc) : null;
            return (
              <div key={s.nct_id} className="grid min-h-12 grid-cols-[96px_minmax(0,1fr)] items-center gap-3 border-t border-slate-900/[0.05] sm:grid-cols-[220px_minmax(0,1fr)]">
                <a href={s.source_url ?? `https://clinicaltrials.gov/study/${s.nct_id}`} target="_blank" rel="noreferrer" className="group min-w-0 py-1.5" title={s.study_title}>
                  <span className="flex items-center gap-1 font-mono text-[13px] text-slate-900 group-hover:text-teal-800">{s.nct_id}<ArrowUpRight className="h-3 w-3 opacity-0 group-hover:opacity-100" /></span>
                  <span className="hidden truncate text-xs text-slate-500 sm:block">{PHASE[s.phase ?? ''] ?? 'Not phased'} · {short(s.modality)} · {STATUS[s.overall_status] ?? s.overall_status}</span>
                </a>
                <div className="relative h-12">
                  {years.map((y) => <i key={y} className="absolute bottom-0 top-0 w-px bg-slate-900/[0.05]" style={{ left: `${pos(new Date(y, 0, 1))}%` }} />)}
                  {a !== null && b !== null && b > a && (
                    <>
                      <i className="absolute top-[22px] h-1 rounded-l-sm bg-slate-400" style={{ left: `${a}%`, width: `${Math.max(0, Math.min(b, pos(now)) - a)}%` }} />
                      {b > pos(now) && <i className="absolute top-[22px] h-1 rounded-r-sm" style={{ left: `${Math.max(a, pos(now))}%`, width: `${b - Math.max(a, pos(now))}%`, background: 'repeating-linear-gradient(90deg,#94a3b8 0 4px,transparent 4px 8px)' }} />}
                    </>
                  )}
                  {b !== null && pc && <i className={`${corner} absolute top-[10px] h-3 w-3`} style={{ left: `${b}%`, background: GOLD }} title={`Primary completion ${day(s.primary_completion_date!)}`} />}
                  <i className="absolute bottom-0 top-0 w-px bg-slate-900" style={{ left: `${pos(now)}%` }} />
                </div>
              </div>
            );
          })}
          {!studies.length && <p className="py-6 text-sm text-slate-500">No active studies in scope for this sponsor.</p>}
          {studies.length === 80 && <p className="mt-3 text-xs text-slate-500">Showing the first 80 by primary completion date.</p>}
          <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-[13px] text-slate-600">
            <span className="inline-flex items-center gap-2"><i className="h-1 w-6 rounded bg-slate-400" />Elapsed</span>
            <span className="inline-flex items-center gap-2"><i className="h-1 w-6" style={{ background: 'repeating-linear-gradient(90deg,#94a3b8 0 4px,transparent 4px 8px)' }} />To primary completion</span>
            <span className="inline-flex items-center gap-2"><i className={corner} style={{ background: GOLD }} />Primary completion, as registered</span>
          </div>
        </div>
      )}
    </section>
  );
}
