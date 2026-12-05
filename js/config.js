/* =========================================================
   Site configuration, shared by index.html and admin.html.
   Fill these in from Supabase: Project Settings → API (see README).
   The publishable/anon key is meant to be public: the database's
   security rules decide what it can do, not secrecy.
   ========================================================= */
window.WEDDING_CONFIG = {
  supabaseUrl: "https://npndrrapskdhzakjxzfp.supabase.co",   // e.g. "https://abcdefghijkl.supabase.co"
  supabaseKey: "sb_publishable_Zz1Zi4jMtfyZKgEkqfC9Bg_DsssPGmD",   // the "anon public" or "publishable" key

  // Optional: the public address of the site, used to build guests'
  // personal links in the admin page. Leave empty to use the address
  // the admin page is opened from.
  siteUrl: "https://phoebeandjack.co.uk/",       // e.g. "https://phoebeandjack.co.uk/"
};
