import { chartTheme, rgba } from './chartTheme';
import { PFM_MODALITY_ORDER, PHASE_GROUPS } from '../../lib/trialFilters';

export type PipelineCell = { modality: string; phase_group: string; n: number };
export type PipelineSelection = { modality: string | null; phase: string | null };

const PHASES = PHASE_GROUPS.map((g) => g.label);
const SHORT: Record<string, string> = {
  'AAV & viral vector gene therapy': 'AAV & viral vector',
  'mAb & large-molecule biologic': 'mAb & large molecule',
  'Small molecule targeted therapy': 'Small molecule',
  'Checkpoint inhibitor / IO': 'Checkpoint / IO',
  'Peptide & oligonucleotide': 'Peptide & oligo',
};
const short = (s: string) => SHORT[s] ?? s;

// Active pipeline as a modality x phase grid. Every cell, row label and
// column label is a button: it selects those studies, and onSelect filters
// the trial list to exactly the studies the number counts.
export function PipelineGrid({ cells, total, selected, onSelect, actionHint }: {
  cells: PipelineCell[];
  total: number;
  selected?: PipelineSelection;
  onSelect: (sel: PipelineSelection) => void;
  actionHint: string;
}) {
  const t = chartTheme();
  const get = (m: string, p: string) => cells.find((c) => c.modality === m && c.phase_group === p)?.n ?? 0;
  const max = Math.max(...cells.map((c) => c.n), 1);
  const rowTotal = (m: string) => PHASES.reduce((a, p) => a + get(m, p), 0);
  const colTotal = (p: string) => PFM_MODALITY_ORDER.reduce((a, m) => a + get(m, p), 0);
  const late = PFM_MODALITY_ORDER.map((m) => ({ m, n: get(m, 'Phase 3') + get(m, 'Phase 2/3') })).sort((a, b) => b.n - a.n)[0];
  const sm = selected?.modality ?? null;
  const sp = selected?.phase ?? null;
  const any = Boolean(sm || sp);
  const inSel = (m: string | null, p: string | null) => (!sm || sm === m) && (!sp || sp === p);
  const toggle = (m: string | null, p: string | null) => onSelect(sm === m && sp === p ? { modality: null, phase: null } : { modality: m, phase: p });
  const focus = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700';

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-4xl">
          <h2 className="text-xl font-medium tracking-[-0.01em] text-slate-900">Active pipeline by phase</h2>
          <p className="mt-1.5 text-sm leading-6 text-slate-600">
            {total.toLocaleString()} studies recruiting, not yet recruiting, enrolling by invitation or active. Phase 2 is the largest stage ({colTotal('Phase 2').toLocaleString()}){late ? `; ${short(late.m)} has the most late-stage studies (${late.n.toLocaleString()} in Phase 2/3 or 3)` : ''}. {actionHint}
          </p>
        </div>
        {any && <button onClick={() => onSelect({ modality: null, phase: null })} className={`rounded-lg border border-slate-900/[0.12] px-3 py-1.5 text-sm text-slate-700 transition-colors hover:bg-slate-100 ${focus}`}>Clear selection</button>}
      </div>
      <div className="mt-5 overflow-x-auto">
        <table className="w-full min-w-[760px] border-separate border-spacing-1 text-sm">
          <thead>
            <tr>
              <th className="w-48 text-left text-xs font-normal text-slate-500"><span className="sr-only">Modality</span></th>
              {PHASES.map((p) => (
                <th key={p} className="px-0 pb-1 text-center text-xs font-normal">
                  <button onClick={() => toggle(null, p)} aria-pressed={!sm && sp === p}
                    className={`rounded-md px-2 py-1 transition-colors hover:bg-slate-100 hover:text-slate-900 ${!sm && sp === p ? 'bg-slate-100 text-slate-900' : 'text-slate-500'} ${focus}`}>
                    {p} <span className="font-mono tabular-nums text-slate-500">{colTotal(p).toLocaleString()}</span>
                  </button>
                </th>
              ))}
              <th className="px-1 pb-1 text-right text-xs font-normal text-slate-500">Total</th>
            </tr>
          </thead>
          <tbody>
            {PFM_MODALITY_ORDER.map((m) => (
              <tr key={m}>
                <th scope="row" className="pr-2 text-left font-normal">
                  <button onClick={() => toggle(m, null)} aria-pressed={sm === m && !sp}
                    className={`w-full truncate rounded-md px-2 py-2 text-left text-sm transition-colors hover:bg-slate-100 hover:text-slate-900 ${sm === m && !sp ? 'bg-slate-100 text-slate-900' : 'text-slate-700'} ${focus}`}>
                    {short(m)}
                  </button>
                </th>
                {PHASES.map((p) => {
                  const n = get(m, p);
                  const k = n ? 0.1 + 0.9 * Math.sqrt(n / max) : 0;
                  const on = inSel(m, p);
                  const exact = sm === m && sp === p;
                  return (
                    <td key={p} className="h-10 p-0">
                      <button disabled={!n} onClick={() => toggle(m, p)} aria-pressed={exact}
                        aria-label={`${m}, ${p}: ${n} active studies`}
                        className={`h-10 w-full rounded-md text-center font-mono text-xs tabular-nums transition-[opacity,box-shadow] disabled:cursor-default ${focus}`}
                        style={{
                          background: n ? rgba(t.accent, k * (t.dark ? 0.85 : 0.9)) : t.track,
                          color: k > 0.55 ? '#0b1526' : t.text,
                          opacity: any && !on ? 0.25 : 1,
                          boxShadow: exact ? `inset 0 0 0 2px ${t.text}` : t.dark && k > 0.7 ? `0 0 14px ${rgba(t.accent, 0.3)}` : 'none',
                          cursor: n ? 'pointer' : 'default',
                        }}>
                        {n || ''}
                      </button>
                    </td>
                  );
                })}
                <td className="pl-2 text-right font-mono text-sm tabular-nums text-slate-900">{rowTotal(m).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs leading-5 text-slate-500">Select a cell, a modality or a phase. Phase 1 includes early Phase 1. Not phased covers studies the registry lists as not applicable or with no phase.</p>
    </div>
  );
}
