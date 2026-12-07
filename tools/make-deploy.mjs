// Builds the web app and assembles a folder you upload to Namecheap (cPanel File Manager or FTP):
//   node tools/make-deploy.mjs            ->  deploy/holoforge/   (upload its CONTENTS to public_html/holoforge/ or public_html/)
//                                             deploy/hf_native_schema.sql   (import once in phpMyAdmin)
// The folder layout on the site:   index.html, assets/ ...      the web app
//                                  api/index.php, api/src/ ...  the PHP API  (https://yoursite/holoforge/api/v1/...)
// config.php is NOT copied: you create api/config/config.php on the server from config.example.php (so no secret travels in a zip).
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'deploy'), site = join(out, 'holoforge');

const build = spawnSync('npm', ['run', 'build', '-w', 'apps/web'], { cwd: root, stdio: 'inherit', shell: true });
if (build.status !== 0) { console.error('The web build failed; nothing was assembled.'); process.exit(1); }

rmSync(out, { recursive: true, force: true });
mkdirSync(join(site, 'api'), { recursive: true });
cpSync(join(root, 'apps/web/dist'), site, { recursive: true, filter: (p) => !p.endsWith('.map') }); // no source maps on the live site

const api = join(root, 'apps/api-php');
for (const f of ['index.php', '.htaccess']) cpSync(join(api, f), join(site, 'api', f));
for (const d of ['src', 'config', 'bin']) {
  cpSync(join(api, d), join(site, 'api', d), { recursive: true, filter: (p) => !/config[\\/]config\.php$/.test(p) });
}
cpSync(join(api, 'sql/hf_native_schema.sql'), join(out, 'hf_native_schema.sql'));

// Safe defaults for the static part (the API folder has its own .htaccess).
writeFileSync(join(site, '.htaccess'), `Options -Indexes
<IfModule mod_headers.c>
  Header always set X-Content-Type-Options "nosniff"
  Header always set Referrer-Policy "strict-origin-when-cross-origin"
  Header always set X-Frame-Options "SAMEORIGIN"
  Header always set Permissions-Policy "camera=(), microphone=(), geolocation=()"
  # After https works on your domain, also enable:
  # Header always set Strict-Transport-Security "max-age=31536000"
</IfModule>
<FilesMatch "^\\.(?!htaccess$)">
  Require all denied
</FilesMatch>
`);
console.log('\nReady: deploy/holoforge/  (upload its contents) and deploy/hf_native_schema.sql (import in phpMyAdmin).');
console.log('Then on the server: copy api/config/config.example.php to api/config/config.php and fill it in. See docs/DEPLOY_XAMPP_NAMECHEAP.md.');
if (!existsSync(join(site, 'index.html'))) { console.error('index.html is missing from the output.'); process.exit(1); }
