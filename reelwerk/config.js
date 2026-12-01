// Reelwerk server settings. The publishable (anon) key is meant to be public: the data is protected
// by login + row level security (supabase/schema.sql). Never put the secret / service_role key here.
window.REELWERK = {
  url: 'https://rjrkvyrctcsnsdpgzfhi.supabase.co',
  key: 'sb_publishable_U3b5RdJYUWwMg6T5pBELjg_rWEamkru',   // publishable key; empty = local mode with data/*.json
};
