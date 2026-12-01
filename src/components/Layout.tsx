import { ReactNode, useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import {
  LayoutDashboard, Package, Building2, ClipboardList,
  CalendarClock, LogOut, Newspaper, Radar, FlaskConical, Activity
} from 'lucide-react';
import { fetchLatestBriefMeta, getLastSeenBriefSignature } from '../lib/weeklyBrief';

export type PageKey =
  | 'dashboard' | 'assets' | 'companies' | 'scoring' | 'changelog'
  | 'scorehistory' | 'catalysts' | 'weeklybrief' | 'abmaudience' | 'marketintelligence' | 'trials' | 'landscape' | 'admin';

// ABM Audience, Scoring, Score History and Admin are hidden from navigation but
// remain reachable by ?view= and from dashboard links.
const NAV: { key: PageKey; label: string; icon: typeof Newspaper }[] = [
  { key: 'landscape', label: 'Trial landscape', icon: Activity },
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'weeklybrief', label: 'Weekly brief', icon: Newspaper },
  { key: 'trials', label: 'Trials', icon: FlaskConical },
  { key: 'marketintelligence', label: 'Market intelligence', icon: Radar },
  { key: 'assets', label: 'Assets', icon: Package },
  { key: 'companies', label: 'Companies', icon: Building2 },
  { key: 'catalysts', label: 'Upcoming catalysts', icon: CalendarClock },
  { key: 'changelog', label: 'Change log', icon: ClipboardList },
];

interface LayoutProps {
  currentPage: PageKey;
  onNavigate: (page: PageKey) => void;
  children: ReactNode;
}

export function Layout({ currentPage, onNavigate, children }: LayoutProps) {
  const { profile, role, signOut } = useAuth();

  const [briefBadge, setBriefBadge] = useState<number>(0);

  useEffect(() => {
    let active = true;
    async function refresh() {
      const { latestWeek, changeCount, scoreCount, signature } = await fetchLatestBriefMeta();
      if (!active) return;
      const lastSeen = getLastSeenBriefSignature();
      if (latestWeek && signature && signature !== lastSeen) {
        setBriefBadge(changeCount + scoreCount || 1);
      } else {
        setBriefBadge(0);
      }
    }
    refresh();
    const onSeen = () => setBriefBadge(0);
    window.addEventListener('cgt:weekly-brief-seen', onSeen);
    const interval = setInterval(refresh, 5 * 60 * 1000);
    return () => {
      active = false;
      window.removeEventListener('cgt:weekly-brief-seen', onSeen);
      clearInterval(interval);
    };
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 lg:flex">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-slate-900/[0.08] bg-white lg:flex">
        <div className="flex h-16 items-center px-5">
          <Wordmark />
        </div>

        <nav aria-label="Main" className="flex-1 space-y-1 px-3 pt-2">
          {NAV.map((item) => {
            const Icon = item.icon;
            const active = currentPage === item.key;
            const showCount = item.key === 'weeklybrief' && briefBadge > 0;
            return (
              <button
                key={item.key}
                onClick={() => onNavigate(item.key)}
                aria-current={active ? 'page' : undefined}
                className={`flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-teal-700 ${
                  active ? 'bg-slate-100 font-medium text-slate-900' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-teal-700' : 'text-slate-400'}`} strokeWidth={1.5} />
                <span className="flex-1 text-left">{item.label}</span>
                {showCount && (
                  <span className="font-mono text-xs tabular-nums text-teal-700" aria-label={`${briefBadge} new updates`}>
                    {briefBadge > 99 ? '99+' : briefBadge} new
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-900/[0.08] px-3 py-3">
          <div className="px-3 py-2">
            <div className="truncate text-sm text-slate-900">{profile?.name || profile?.email || 'User'}</div>
            <div className="mt-0.5 truncate text-xs text-slate-500">
              <span className="capitalize">{role}</span>{profile?.email ? ` · ${profile.email}` : ''}
            </div>
          </div>
          <button
            onClick={signOut}
            className="flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-sm text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-900"
          >
            <LogOut className="h-4 w-4" strokeWidth={1.5} />
            Sign out
          </button>
        </div>
      </aside>

      <div className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-slate-900/[0.08] bg-white px-4 lg:hidden">
        <Wordmark />
        <select
          value={currentPage}
          onChange={(event) => onNavigate(event.target.value as PageKey)}
          aria-label="Navigate"
          className="max-w-[176px] rounded-lg border border-slate-900/10 bg-white px-2 py-1.5 text-sm text-slate-800"
        >
          {NAV.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
        </select>
      </div>
      <main className="min-w-0 flex-1">
        <div className="mx-auto max-w-[1520px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {children}
        </div>
      </main>
    </div>
  );
}

function Wordmark() {
  return (
    <div className="flex items-baseline gap-2">
      <span className="text-[17px] font-medium tracking-[-0.01em] text-slate-900">
        <span className="text-teal-800">CGT</span> Intelligence
      </span>
    </div>
  );
}
