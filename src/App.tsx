import { useState } from 'react';
import { Layout, PageKey } from './components/Layout';
import { Dashboard } from './components/Dashboard';
import { AssetsList } from './components/AssetsList';
import { AssetDetail } from './components/AssetDetail';
import { AssetEditForm } from './components/AssetEditForm';
import { Companies } from './components/Companies';
import { ScoringPage } from './components/ScoringPage';
import { ChangeLogPage } from './components/ChangeLogPage';
import { ScoreHistoryPage } from './components/ScoreHistoryPage';
import { CatalystsPage } from './components/CatalystsPage';
import { WeeklyBriefPage } from './components/WeeklyBriefPage';
import { AbmAudiencePage } from './components/AbmAudiencePage';
import { AdminPage } from './components/AdminPage';
import { MarketDemandPage } from './components/MarketDemandPage';
import { TrialsPage } from './components/TrialsPage';
import { LandscapePage } from './components/LandscapePage';
import { Login, SetPassword } from './components/Login';
import { useAuth } from './contexts/AuthContext';

function initialPage(): PageKey {
  const requested = new URLSearchParams(window.location.search).get('view');
  const pages: PageKey[] = ['dashboard', 'assets', 'companies', 'scoring', 'changelog', 'scorehistory', 'catalysts', 'weeklybrief', 'abmaudience', 'marketintelligence', 'trials', 'landscape', 'admin'];
  if (pages.includes(requested as PageKey)) return requested as PageKey;
  // The PFM address opens on the trial landscape.
  return window.location.hostname.startsWith('pfm.') ? 'landscape' : 'dashboard';
}

// Everything sits behind sign-in. A follow-up from an invite or reset link
// sets a password first; an account an admin has not activated sees a notice.
function App() {
  const { user, profile, loading, needsPassword, signOut } = useAuth();
  if (loading) return <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">Loading</div>;
  if (!user) return <Login />;
  if (needsPassword) return <SetPassword />;
  if (!profile || !profile.is_active) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="max-w-sm rounded-2xl border border-slate-900/[0.08] bg-white p-8 text-sm text-slate-600">
          <h1 className="text-2xl font-medium tracking-[-0.02em] text-slate-900">Account not active</h1>
          <p className="mt-2">{user.email} is signed in but has not been given access yet. Ask an administrator to activate it.</p>
          <button onClick={signOut} className="mt-6 text-teal-800 hover:text-teal-900">Sign out</button>
        </div>
      </div>
    );
  }
  return <Workspace />;
}

function Workspace() {
  const { role } = useAuth();
  const [page, setPage] = useState<PageKey>(initialPage);
  const [openAssetId, setOpenAssetId] = useState<string | null>(null);
  const [creatingAsset, setCreatingAsset] = useState(false);

  // Admins and analysts see edit and scoring controls; viewers get a read-only site.
  const canEdit = role === 'admin' || role === 'analyst';
  // InspiroGene ABM audiences and engagement data are admin-only (see the
  // 20261201180000 migration); everyone else never sees those controls.
  const isAdmin = role === 'admin';

  function navigate(p: PageKey) {
    setPage(p);
    const url = new URL(window.location.href);
    if (p === 'dashboard') url.searchParams.delete('view');
    else url.searchParams.set('view', p);
    window.history.replaceState({}, '', url);
    setOpenAssetId(null);
    setCreatingAsset(false);
  }

  function openAsset(id: string) {
    setOpenAssetId(id);
    setCreatingAsset(false);
  }

  function content() {
    if (creatingAsset) {
      return (
        <AssetEditForm
          onCancel={() => setCreatingAsset(false)}
          onSaved={() => { setCreatingAsset(false); setPage('assets'); }}
        />
      );
    }
    if (openAssetId) {
      return (
        <AssetDetail
          assetId={openAssetId}
          onBack={() => setOpenAssetId(null)}
        />
      );
    }
    switch (page) {
      case 'dashboard': return <Dashboard onNavigate={navigate} onOpenAsset={openAsset} abm={isAdmin} />;
      case 'assets': return <AssetsList onOpenAsset={openAsset} onCreateAsset={() => setCreatingAsset(true)} canEdit={canEdit} />;
      case 'companies': return <Companies onOpenAsset={openAsset} canEdit={canEdit} />;
      case 'scoring': return <ScoringPage />;
      case 'changelog': return <ChangeLogPage onOpenAsset={openAsset} />;
      case 'scorehistory': return <ScoreHistoryPage onOpenAsset={openAsset} />;
      case 'catalysts': return <CatalystsPage onOpenAsset={openAsset} />;
      case 'weeklybrief': return <WeeklyBriefPage onOpenAsset={openAsset} abm={isAdmin} />;
      case 'abmaudience': return isAdmin ? <AbmAudiencePage /> : <Dashboard onNavigate={navigate} onOpenAsset={openAsset} abm={false} />;
      case 'marketintelligence': return <MarketDemandPage />;
      case 'trials': return <TrialsPage />;
      case 'landscape': return <LandscapePage />;
      case 'admin': return <AdminPage />;
      default: return <Dashboard onNavigate={navigate} onOpenAsset={openAsset} abm={isAdmin} />;
    }
  }

  return (
    <Layout currentPage={page} onNavigate={navigate}>
      {content()}
    </Layout>
  );
}

export default App;
