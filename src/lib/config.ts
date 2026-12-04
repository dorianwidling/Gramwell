// Public Supabase settings for Gramwell's own project, set as VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
// (Vercel environment variables, and GitHub repository variables for the Android build).
// The publishable key is designed to ship in apps: row-level security means each signed-in person can only reach their own data.
// Left empty, the app still works fully offline on the device, without sign-in, sync or AI.
export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL || ''
export const SUPABASE_ANON_KEY: string = import.meta.env.VITE_SUPABASE_ANON_KEY || ''
