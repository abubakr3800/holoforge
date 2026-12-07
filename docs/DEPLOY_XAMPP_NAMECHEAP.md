# Run on XAMPP, deploy to Namecheap

The server part is plain PHP + MySQL (`apps/api-php`). No Docker, Redis, Horizon or Composer is needed for the builder. Those stay optional for heavy jobs later (Railway).

## A. XAMPP (your PC, folder `c:\xampp2\htdocs\holoforge3`)

1. **Database.** Open phpMyAdmin, create a database `holoforge` (collation `utf8mb4_unicode_ci`). Open it, Import tab, choose `apps\api-php\sql\hf_native_schema.sql`, Go. You should see six tables starting with `hf_`.
2. **Config.** Copy `apps\api-php\config\config.example.php` to `config.php` in the same folder. Set `db.name` (`holoforge`), `db.user` (`root`), `db.pass` (empty on a default XAMPP). Make the secret:
   `C:\xampp2\php\php.exe -r "echo bin2hex(random_bytes(32));"` and paste it into `secret`.
3. **First person.** `C:\xampp2\php\php.exe apps\api-php\bin\create-user.php you@example.com "Your Name"` and type a password of at least 10 characters (on Windows it is visible while typing).
4. **Check the API.** Open `http://localhost/holoforge3/apps/api-php/api/v1/capabilities`. You should see JSON starting with `{"api":"holoforge-native-php"`. If you get a 404, Apache's `mod_rewrite` or `AllowOverride All` is off for htdocs (XAMPP has both on by default).
5. **Run the app.** In PowerShell from `c:\xampp2\htdocs\holoforge3`:
   `npm install`, then `$env:HF_API="http://localhost/holoforge3/apps/api-php"; npm run dev`, then open `http://localhost:5173`. In Command Prompt use `set HF_API=http://localhost/holoforge3/apps/api-php` instead.
   Without `HF_API` the app uses the in-memory dev stand-in (`npm run dev:api`), which has demo accounts and no MySQL.

Tests (optional): with the API reachable, `HF_CONTRACT_URL=http://localhost/holoforge3/apps/api-php/api/v1 HF_EMAIL=... HF_PASSWORD=... npm run test:contract -w apps/web`, and the browser-style checks in `apps/api-php/README.md`.

## B. Namecheap

1. **Database.** cPanel, MySQL Databases: create (or reuse) a database and a user; give the user only SELECT, INSERT, UPDATE, DELETE. phpMyAdmin, select the database, Import `deploy/hf_native_schema.sql` (made in step 2). The `hf_` tables sit next to your existing ones.
2. **Build the upload folder** on your PC: `node tools/make-deploy.mjs`. It builds the app and creates `deploy/holoforge/` (web app + `api/`) and `deploy/hf_native_schema.sql`.
3. **Upload** the contents of `deploy/holoforge/` (File Manager or FTP) to `public_html/holoforge/` (or `public_html/` if the tool lives at the root of the site). The app then is `https://shortcircuit.company/holoforge/` and the API `https://shortcircuit.company/holoforge/api/v1/`. They share one address: that is why there is no server field.
4. **Config on the server.** In `api/config/` copy `config.example.php` to `config.php` and edit it with File Manager: Namecheap's DB host (usually `localhost`), database, user, password, a new `secret`. Never reuse the XAMPP secret.
5. **People.** Either point `users` in `config.php` at your existing users table (needs bcrypt/argon2 hashes), or add people to `hf_users`: make the hash on your PC with `C:\xampp2\php\php.exe -r "echo password_hash('the-password', PASSWORD_DEFAULT);"` and insert a row in phpMyAdmin (`email`, `name`, `password_hash`, `active` = 1).
6. **Check** `https://shortcircuit.company/holoforge/api/v1/capabilities`, then open the app and sign in.
7. In cPanel, Select PHP Version: use 8.1 or newer, with `pdo_mysql`, `mbstring` and `zlib` enabled.

## Before you go live
- [ ] The database user has only SELECT, INSERT, UPDATE, DELETE.
- [ ] https works; uncomment the https redirect in `api/.htaccess` and the HSTS line in the web `.htaccess`.
- [ ] `config.php` is not readable from the web (`https://.../api/config/config.php` must give 403), ideally moved outside `public_html` with `HF_CONFIG` set.
- [ ] `debug` is `false`; no demo users exist.
- [ ] Cloudflare or another firewall in front (set `trusted_ip_header` to `HTTP_CF_CONNECTING_IP` only when you really use it).
- [ ] Database and code backups are scheduled and one restore was tested.
- [ ] Railway (optional): put its address in `heavy_url`; the worker talks to this API with a bearer token, not to MySQL.
