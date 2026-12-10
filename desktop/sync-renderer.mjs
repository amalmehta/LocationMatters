// Copies the web app into desktop/renderer so the Mac app ships the same UI and data.
// Run: node sync-renderer.mjs  (npm start and npm run dist do it for you)
import { cpSync, existsSync, mkdirSync, rmSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "..", "app");
const out = join(here, "renderer");

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const f of ["index.html", "app.js", "survey.js", "scoring.js", "geomap.js", "listings.js", "data.js"]) cpSync(join(src, f), join(out, f));
cpSync(join(src, "photos", "_sprites"), join(out, "photos", "_sprites"), { recursive: true });
cpSync(join(src, "photos", "_metros"), join(out, "photos", "_metros"), { recursive: true });
for (const dir of ["geo", "districts"]) {
  if (existsSync(join(src, dir))) cpSync(join(src, dir), join(out, dir), { recursive: true });
}

// The page is served whole here, not wrapped by the artifact host, so add the shell.
const page = readFileSync(join(out, "index.html"), "utf8");
writeFileSync(join(out, "index.html"), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' https://cdnjs.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self' https://cdnjs.cloudflare.com; form-action 'none'; base-uri 'none'">
<style>:root{color-scheme:light dark}body{margin:0}img{max-width:100%}[hidden]{display:none!important}</style>
</head>
<body>
${page}
</body>
</html>
`);

const size = (p) => statSync(p).size;
console.log(`Synced renderer: ${(size(join(out, "data.js")) / 1024).toFixed(0)} KB of data + per-city neighborhoods + sprite sheets`);
