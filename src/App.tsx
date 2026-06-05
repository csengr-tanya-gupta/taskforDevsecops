import { useState, useEffect } from 'react';
import { isSupabaseConfigured, supabase, clearSupabaseConfig } from './supabaseClient';
import SupabaseConnect from './components/SupabaseConnect';
import Auth from './components/Auth';
import Dashboard from './components/Dashboard';
import GroupDetail from './components/GroupDetail';
import { 
  LayoutDashboard, 
  User as UserIcon, 
  Database, 
  Smartphone, 
  LogOut, 
  UserCheck 
} from 'lucide-react';

type Tab = 'dashboard' | 'profile';

export default function App() {
  const [supabaseConnected] = useState(isSupabaseConfigured());
  const [session, setSession] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<Tab>('dashboard');
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  
  // Profile settings state
  const [profile, setProfile] = useState<any>(null);
  const [displayName, setDisplayName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileMsg, setProfileMsg] = useState({ text: '', type: '' });

  // PWA installation state
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [isInstallable, setIsInstallable] = useState(false);

  // Monitor PWA installation prompt
  useEffect(() => {
    const handleBeforeInstallPrompt = (e: Event) => {
      // Prevent the mini-infobar from appearing on mobile
      e.preventDefault();
      // Stash the event so it can be triggered later.
      setDeferredPrompt(e);
      // Update UI notify the user they can install the PWA
      setIsInstallable(true);
    };

    window.addEventListener('beforebeforeinstallprompt' as any, handleBeforeInstallPrompt);
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);

    // Check if app is already installed/running in standalone mode
    if (window.matchMedia('(display-mode: standalone)').matches) {
      setIsInstallable(false);
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    };
  }, []);

  // Monitor auth status
  useEffect(() => {
    if (!supabaseConnected) {
      setLoading(false);
      return;
    }

    // Get current session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setLoading(false);
    });

    // Listen to changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      setSelectedGroupId(null); // Reset navigation when session changes
      setActiveTab('dashboard');
      setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, [supabaseConnected]);

  // Fetch profile details when session is active
  const fetchProfile = async () => {
    if (!session?.user) return;
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', session.user.id)
        .single();
      
      if (error) throw error;
      if (data) {
        setProfile(data);
        setDisplayName(data.display_name || '');
        setAvatarUrl(data.avatar_url || '');
      }
    } catch (err) {
      console.error('Error fetching profile:', err);
    }
  };

  useEffect(() => {
    if (session?.user) {
      fetchProfile();
    } else {
      setProfile(null);
    }
  }, [session]);

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.user) return;
    setProfileLoading(true);
    setProfileMsg({ text: '', type: '' });

    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          display_name: displayName.trim(),
          avatar_url: avatarUrl.trim(),
        })
        .eq('id', session.user.id);

      if (error) throw error;

      setProfileMsg({ text: 'Profile updated successfully!', type: 'success' });
      fetchProfile();
    } catch (err: any) {
      setProfileMsg({ text: err.message || 'Failed to update profile.', type: 'danger' });
    } finally {
      setProfileLoading(false);
    }
  };

  const handleInstallPWA = async () => {
    if (!deferredPrompt) return;
    // Show the install prompt
    deferredPrompt.prompt();
    // Wait for the user to respond to the prompt
    const { outcome } = await deferredPrompt.userChoice;
    console.log(`User response to install prompt: ${outcome}`);
    // We've used the prompt, and can't use it again
    setDeferredPrompt(null);
    setIsInstallable(false);
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
  };

  // Render loading state
  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', backgroundColor: 'var(--bg-primary)' }}>
        <div className="shimmer" style={{ width: '80px', height: '80px', borderRadius: '50%' }}></div>
      </div>
    );
  }

  // View: Configure Supabase
  if (!supabaseConnected) {
    return <SupabaseConnect />;
  }

  // View: Login / Signup
  if (!session) {
    return <Auth />;
  }

  // Main app view (authenticated)
  return (
    <div className="app-container">
      {/* Desktop Sidebar */}
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">
            <span style={{ fontSize: '20px', fontWeight: 'bold', color: '#121214' }}>$</span>
          </div>
          <span className="brand-name">Splitwise</span>
        </div>

        <nav className="nav-links">
          <button 
            onClick={() => { setSelectedGroupId(null); setActiveTab('dashboard'); }} 
            className={`nav-item ${activeTab === 'dashboard' && selectedGroupId === null ? 'active' : ''}`}
          >
            <LayoutDashboard size={18} /> Dashboard
          </button>
          <button 
            onClick={() => { setSelectedGroupId(null); setActiveTab('profile'); }} 
            className={`nav-item ${activeTab === 'profile' ? 'active' : ''}`}
          >
            <UserIcon size={18} /> Profile & Settings
          </button>
        </nav>

        {profile && (
          <div className="user-profile-widget">
            <img src={profile.avatar_url} alt={profile.display_name} className="avatar" />
            <div className="user-info">
              <span className="user-name">{profile.display_name || 'Loading...'}</span>
              <span className="user-email">{profile.email}</span>
            </div>
          </div>
        )}
      </aside>

      {/* Main Content Area */}
      <main className="main-content">
        {selectedGroupId ? (
          <GroupDetail 
            groupId={selectedGroupId} 
            userId={session.user.id} 
            onBack={() => setSelectedGroupId(null)} 
          />
        ) : activeTab === 'dashboard' ? (
          <Dashboard 
            userId={session.user.id} 
            onSelectGroup={(id) => setSelectedGroupId(id)} 
            onLogout={handleLogout}
          />
        ) : (
          /* Profile Tab View */
          <div>
            <div className="panel-header" style={{ marginBottom: '24px' }}>
              <div>
                <h1 style={{ fontSize: '28px', margin: 0, fontWeight: 800 }}>Profile Settings</h1>
                <p style={{ color: 'var(--text-secondary)', fontSize: '14px' }}>Configure your account details</p>
              </div>
            </div>

            <div className="grid-2-col">
              {/* Profile details form */}
              <div className="panel">
                <h3 className="panel-title" style={{ marginBottom: '20px' }}>Personal Info</h3>
                
                {profileMsg.text && (
                  <div className={`alert alert-${profileMsg.type}`}>
                    {profileMsg.text}
                  </div>
                )}

                <form onSubmit={handleUpdateProfile} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <div className="form-group">
                    <label className="form-label">Email Address (Read-only)</label>
                    <input 
                      type="text" 
                      className="form-control" 
                      value={profile?.email || ''} 
                      disabled 
                      style={{ opacity: 0.6, cursor: 'not-allowed' }}
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">Display Name</label>
                    <input 
                      type="text" 
                      className="form-control" 
                      placeholder="e.g. Jane Doe"
                      value={displayName} 
                      onChange={(e) => setDisplayName(e.target.value)}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">Avatar URL</label>
                    <input 
                      type="url" 
                      className="form-control" 
                      placeholder="https://example.com/avatar.jpg"
                      value={avatarUrl} 
                      onChange={(e) => setAvatarUrl(e.target.value)}
                    />
                  </div>

                  {avatarUrl && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '4px' }}>
                      <span className="form-label">Avatar Preview:</span>
                      <img src={avatarUrl} alt="Preview" className="avatar" style={{ width: '48px', height: '48px' }} />
                    </div>
                  )}

                  <button type="submit" disabled={profileLoading} className="btn btn-primary flex-row justify-center gap-sm">
                    <UserCheck size={18} /> {profileLoading ? 'Saving...' : 'Update Details'}
                  </button>
                </form>
              </div>

              {/* Extras panel (PWA installation, DB credentials change) */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
                {/* PWA Install Block */}
                <div className="panel" style={{ textAlign: 'center' }}>
                  <Smartphone size={32} style={{ color: 'var(--primary)', marginBottom: '12px' }} />
                  <h3 style={{ marginBottom: '8px' }}>Install Splitwise App</h3>
                  <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '16px' }}>
                    Install this app on your smartphone, tablet, or PC for a full-screen, offline-friendly Splitwise experience.
                  </p>
                  {isInstallable ? (
                    <button onClick={handleInstallPWA} className="btn btn-primary btn-block flex-row justify-center gap-sm">
                      Install Now
                    </button>
                  ) : (
                    <button className="btn btn-secondary btn-block" disabled style={{ opacity: 0.6, cursor: 'default' }}>
                      {window.matchMedia('(display-mode: standalone)').matches 
                        ? 'App Installed & Running' 
                        : 'PWA Install Not Supported'}
                    </button>
                  )}
                </div>

                {/* DB Config Block */}
                <div className="panel" style={{ textAlign: 'center' }}>
                  <Database size={32} style={{ color: 'var(--owe-color)', marginBottom: '12px' }} />
                  <h3 style={{ marginBottom: '8px' }}>Database Settings</h3>
                  <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '16px' }}>
                    You are connected to Supabase. If you want to connect to a different database project, disconnect below.
                  </p>
                  <button onClick={clearSupabaseConfig} className="btn btn-danger btn-block flex-row justify-center gap-sm">
                    Disconnect Database
                  </button>
                </div>

                {/* Logout Block */}
                <button 
                  onClick={handleLogout} 
                  className="btn btn-secondary flex-row justify-center gap-sm btn-block"
                  style={{ border: '1px solid var(--owe-color)', color: 'var(--owe-color)' }}
                >
                  <LogOut size={18} /> Sign Out of Splitwise
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Mobile bottom navigation bar */}
      <nav className="mobile-tabs">
        <button 
          onClick={() => { setSelectedGroupId(null); setActiveTab('dashboard'); }} 
          className={`mobile-tab-item ${activeTab === 'dashboard' && selectedGroupId === null ? 'active' : ''}`}
        >
          <LayoutDashboard size={20} />
          <span>Dashboard</span>
        </button>
        <button 
          onClick={() => { setSelectedGroupId(null); setActiveTab('profile'); }} 
          className={`mobile-tab-item ${activeTab === 'profile' ? 'active' : ''}`}
        >
          <UserIcon size={20} />
          <span>Settings</span>
        </button>
      </nav>
    </div>
  );
}
