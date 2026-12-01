import { useState } from 'react';
import { Layout, PageKey } from './components/Layout';
import { AssetsList } from './components/AssetsList';
import { AssetDetail } from './components/AssetDetail';
import { AssetEditForm } from './components/AssetEditForm';
import { Companies } from './components/Companies';
import { CatalystsPage } from './components/CatalystsPage';
import { WeeklyBriefPage } from './components/WeeklyBriefPage';
import { AdminPage } from './components/AdminPage';
import { MarketDemandPage } from './components/MarketDemandPage';
import { TrialsPage } from './components/TrialsPage';
import { LandscapePage } from './components/LandscapePage';
import { SignalsPage } from './components/SignalsPage';
import { TrendsPage } from './components/TrendsPage';
import { OusPage } from './components/OusPage';
import { Login, SetPassword } from './components/Login';
import { useAuth } from './contexts/AuthContext';

function initialPage(): PageKey {
  const requested = new URLSearchParams(window.location.search).get('view');
  const pages: PageKey[] = ['landscape', 'weeklybrief', 'signals', 'trends', 'trials', 'marketintelligence', 'companies', 'assets', 'catalysts', 'ous', 'admin'];
  if (pages.includes(requested as PageKey)) return requested as PageKey;
  return 'landscape';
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

  function navigate(p: PageKey) {
    setPage(p);
    const url = new URL(window.location.href);
    if (p === 'landscape') url.searchParams.delete('view');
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
      case 'landscape': return <LandscapePage />;
      case 'weeklybrief': return <WeeklyBriefPage onNavigate={navigate} />;
      case 'signals': return <SignalsPage />;
      case 'trends': return <TrendsPage />;
      case 'ous': return <OusPage />;
      case 'trials': return <TrialsPage />;
      case 'marketintelligence': return <MarketDemandPage />;
      case 'companies': return <Companies onOpenAsset={openAsset} canEdit={canEdit} />;
      case 'assets': return <AssetsList onOpenAsset={openAsset} onCreateAsset={() => setCreatingAsset(true)} canEdit={canEdit} />;
      case 'catalysts': return <CatalystsPage />;
      case 'admin': return <AdminPage />;
      default: return <LandscapePage />;
    }
  }

  return (
    <Layout currentPage={page} onNavigate={navigate}>
      {content()}
    </Layout>
  );
}

export default App;
