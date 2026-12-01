import { REGULATORY_RUBRIC, COMMERCIAL_INFRA_RUBRIC, MARKET_ATTRACTIVENESS_RUBRIC } from '../lib/scoring';

export function RubricPanel() {
  return (
    <div className="space-y-5">
      <div className="bg-teal-50 border border-teal-200 rounded-xl p-5">
        <h2 className="font-medium text-slate-900 text-sm mb-2">Scoring formulas</h2>
        <div className="text-sm">
          <div>
            <div className="text-xs text-teal-700 font-medium">Commercial readiness</div>
            <div className="mt-1 font-mono text-xs bg-white border border-teal-200 rounded p-2">
              (Regulatory × 0.40 + Commercial Infra × 0.35 + Market × 0.25) × 20
            </div>
            <div className="mt-2 text-xs text-slate-600 space-y-1">
              <div>· Clinical hold → cap at 30</div>
              <div>· No manufacturing pathway → cap at 40</div>
              <div>· Supported U.S. launch beyond 24 months → cap at 50</div>
              <div>· No US path → score 0 and exclude</div>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Rubric title="Regulatory score" rubric={REGULATORY_RUBRIC} />
        <Rubric title="Commercial infrastructure score" rubric={COMMERCIAL_INFRA_RUBRIC} />
        <Rubric title="Market attractiveness score" rubric={MARKET_ATTRACTIVENESS_RUBRIC} />
      </div>
    </div>
  );
}

function Rubric({ title, rubric }: { title: string; rubric: Record<number, string> }) {
  return (
    <div className="bg-white rounded-xl border border-slate-900/[0.08] p-5">
      <h3 className="font-medium text-slate-900 mb-3 text-sm">{title}</h3>
      <div className="space-y-2">
        {Object.entries(rubric).sort(([a], [b]) => Number(b) - Number(a)).map(([score, desc]) => (
          <div key={score} className="flex items-start gap-3">
            <div className="w-7 h-7 rounded-lg bg-teal-50 text-teal-700 font-medium text-sm flex items-center justify-center flex-shrink-0">
              {score}
            </div>
            <div className="text-sm text-slate-700 pt-0.5">{desc}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
