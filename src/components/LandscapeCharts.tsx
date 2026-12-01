import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Loader2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { ACTIVE_STATUSES, PFM_MODALITY_ORDER } from '../lib/trialFilters';

// Charts from the trial landscape: the starts ridgeline (pfm_overview())
// and a sponsor's active studies as a timeline.

type Ridge = { modality: string; month: string; n: number };
type Readout = { nct_id: string; study_title: string; sponsor_name: string; modality: string; phase_group: string; overall_status: string; study_start_date: string | null; primary_completion_date: string; source_url: string | null };
type Sponsor = { sponsor_name: string; active: number; starts12: number; due12: number; late: number; top_modality: string | null };
export type Overview = {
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

export function Ridgeline({ data }: { data: Overview }) {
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

export function SponsorTimeline({ sponsors, title, week, today, onClose }: { sponsors: string[]; title: string; week: string; today: string; onClose?: () => void }) {
  const [studies, setStudies] = useState<Study[] | null>(null);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    setStudies(null);
    supabase.from('cgt_trial_market_snapshots')
      .select('nct_id, study_title, modality, phase, overall_status, study_start_date, primary_completion_date, source_url')
      .eq('snapshot_week', week).eq('sponsor_class', 'INDUSTRY').in('sponsor_name', sponsors).in('overall_status', ACTIVE_STATUSES).in('modality', PFM_MODALITY_ORDER)
      .order('primary_completion_date', { ascending: true, nullsFirst: false }).limit(80)
      .then(({ data }) => { setStudies((data ?? []) as Study[]);  });
  }, [sponsors, week]);

  const now = toDate(today);
  const t0 = new Date(now.getFullYear() - 3, 0, 1), t1 = new Date(now.getFullYear() + 4, 0, 1);
  const pos = (d: Date) => Math.max(0, Math.min(100, ((d.getTime() - t0.getTime()) / (t1.getTime() - t0.getTime())) * 100));
  const years = Array.from({ length: t1.getFullYear() - t0.getFullYear() }, (_, i) => t0.getFullYear() + i);

  return (
    <section ref={ref} className={`${card} scroll-mt-4`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-medium text-slate-900">{title}: active studies</h2>
          <p className="mt-1 text-sm leading-6 text-slate-600">Bar runs from study start to registered primary completion. Gold corners are primary completion; the dark line is today.</p>
        </div>
        {onClose && <button onClick={onClose} className="rounded-lg border border-slate-900/[0.12] px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100">Close</button>}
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
