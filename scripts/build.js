// Netlify build step.
// Copies the site's public files into dist/ and writes dist/js/config.js
// from environment variables, so the addresses never live in the repository.
//
// Environment variables (Netlify: Site configuration → Environment variables):
//   SUPABASE_URL   Supabase Project URL
//   SUPABASE_KEY   Supabase publishable (or anon public) key
//   SITE_URL       Public address of the site, e.g. https://example.com/ (optional)

const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const out = path.join(root, "dist");
const PUBLIC_FILES = ["index.html", "admin.html", "css", "js"];

const missing = ["SUPABASE_URL", "SUPABASE_KEY"].filter((name) => !process.env[name]);
if (missing.length) {
  console.error(`Missing environment variable(s): ${missing.join(", ")}`);
  process.exit(1);
}

fs.rmSync(out, { recursive: true, force: true });
for (const item of PUBLIC_FILES) {
  fs.cpSync(path.join(root, item), path.join(out, item), { recursive: true });
}

const config = {
  supabaseUrl: process.env.SUPABASE_URL.trim(),
  supabaseKey: process.env.SUPABASE_KEY.trim(),
  siteUrl: (process.env.SITE_URL || "").trim(),
};
fs.writeFileSync(
  path.join(out, "js", "config.js"),
  `// Generated at build time by scripts/build.js\nwindow.WEDDING_CONFIG = ${JSON.stringify(config, null, 2)};\n`,
);

console.log(`Built ${PUBLIC_FILES.join(", ")} into dist/ with config for ${config.siteUrl || "(no siteUrl)"}`);
