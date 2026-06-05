import { createClient } from '@supabase/supabase-js';

// Retrieve credentials from environment variables or localStorage fallback
export const getSupabaseConfig = () => {
  const envUrl = import.meta.env.VITE_SUPABASE_URL;
  const envKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  
  const localUrl = localStorage.getItem('supabase_url');
  const localKey = localStorage.getItem('supabase_anon_key');
  
  return {
    url: envUrl || localUrl || '',
    key: envKey || localKey || ''
  };
};

const config = getSupabaseConfig();

export const isSupabaseConfigured = () => {
  return config.url !== '' && config.key !== '';
};

// Create client (with fallback mock strings to prevent crashes if not set yet)
export const supabase = createClient(
  config.url || 'https://placeholder-project.supabase.co',
  config.key || 'placeholder-anon-key'
);

export const saveSupabaseConfig = (url: string, key: string) => {
  localStorage.setItem('supabase_url', url.trim());
  localStorage.setItem('supabase_anon_key', key.trim());
  window.location.reload();
};

export const clearSupabaseConfig = () => {
  localStorage.removeItem('supabase_url');
  localStorage.removeItem('supabase_anon_key');
  window.location.reload();
};
