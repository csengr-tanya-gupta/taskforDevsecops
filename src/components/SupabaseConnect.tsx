import React, { useState } from 'react';
import { saveSupabaseConfig } from '../supabaseClient';
import { Database, Key, Globe, Copy, Check } from 'lucide-react';

export default function SupabaseConnect() {
  const [url, setUrl] = useState('');
  const [anonKey, setAnonKey] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  const handleConnect = (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim() || !anonKey.trim()) {
      setError('Please provide both the Supabase URL and the Anon Key.');
      return;
    }
    if (!url.startsWith('https://')) {
      setError('The Supabase URL must start with https://');
      return;
    }
    setError('');
    saveSupabaseConfig(url, anonKey);
  };

  const sqlMigration = `-- Copy this SQL into your Supabase SQL Editor and run it
-- It sets up the required tables, triggers, and security policies

-- Create public profiles table
CREATE TABLE public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    display_name TEXT,
    avatar_url TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Enable RLS
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
-- [View migration file in supabase/migrations/ for the full SQL schema]`;

  const copySql = () => {
    navigator.clipboard.writeText(sqlMigration);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="connect-container">
      <div className="connect-card">
        <div className="connect-icon">
          <Database size={32} />
        </div>
        <h2 className="connect-title">Connect Supabase DB</h2>
        <p className="connect-desc">
          To run this Splitwise clone, please input your Supabase project API credentials. 
          They will be securely saved locally in your browser's storage.
        </p>

        {error && <div className="alert alert-danger">{error}</div>}

        <form onSubmit={handleConnect} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div className="form-group">
            <label className="form-label flex-row gap-sm">
              <Globe size={16} /> Supabase Project URL
            </label>
            <input
              type="text"
              className="form-control"
              placeholder="https://your-project.supabase.co"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label flex-row gap-sm">
              <Key size={16} /> Supabase Anon Key
            </label>
            <input
              type="password"
              className="form-control"
              placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
              value={anonKey}
              onChange={(e) => setAnonKey(e.target.value)}
              required
            />
          </div>

          <button type="submit" className="btn btn-primary btn-block">
            Connect & Save
          </button>
        </form>

        <div style={{ marginTop: '32px', textAlign: 'left', borderTop: '1px solid var(--border-color)', paddingTop: '24px' }}>
          <h4 style={{ marginBottom: '10px' }}>Supabase SQL Migration</h4>
          <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '12px' }}>
            Ensure you run the database migrations. You can copy the migration SQL from: 
            <code style={{ display: 'block', margin: '8px 0', padding: '10px', fontSize: '12px', background: 'var(--bg-tertiary)' }}>
              supabase/migrations/20260605000000_splitwise_schema.sql
            </code>
          </p>
          <button 
            onClick={copySql}
            className="btn btn-secondary btn-sm flex-row gap-sm"
            style={{ width: 'auto' }}
          >
            {copied ? <Check size={14} className="text-success" /> : <Copy size={14} />}
            {copied ? 'Copied migration snippet!' : 'Copy migration snippet'}
          </button>
        </div>
      </div>
    </div>
  );
}
