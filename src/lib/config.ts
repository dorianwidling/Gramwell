// Public Supabase settings for Gramwell's own project. The publishable key is designed to ship in apps:
// row-level security means each signed-in person can only reach their own data.
// VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (Vercel, or GitHub variables for the Android build) override these.
export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL || 'https://fsqjsjowifgstdvwxdfh.supabase.co'
export const SUPABASE_ANON_KEY: string = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_GlmxRKGnoOOdhqK42aqGKg_2EKLK74f'
