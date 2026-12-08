<?php
// Copy this file to config.php and fill it in. config.php is never committed and is blocked from the web by .htaccess.
// Namecheap: use the MySQL values from cPanel (the database user needs SELECT, INSERT, UPDATE, DELETE only).
return [
    'db' => [
        'host' => '127.0.0.1',        // XAMPP: 127.0.0.1. Namecheap shared hosting: usually localhost
        'port' => 3306,
        'name' => 'holoforge',
        'user' => 'root',             // XAMPP default. On Namecheap use a dedicated user with a strong password
        'pass' => '',
    ],
    // A long random string (at least 32 characters). Makes workspace ids opaque. Changing it changes every workspace id.
    // Generate: php -r "echo bin2hex(random_bytes(32)), PHP_EOL;"
    'secret' => 'CHANGE-ME-CHANGE-ME-CHANGE-ME-CHANGE-ME',

    // Who can sign in. Default: the hf_users table from sql/hf_native_schema.sql (create people with bin/create-user.php).
    // To use YOUR existing users table instead, change the names below. Passwords there must be bcrypt/argon2 hashes
    // (the kind password_hash() makes). MD5/SHA1/plain text are refused on purpose.
    'users' => [
        'table'    => 'hf_users',
        'id'       => 'id',
        'email'    => 'email',
        'name'     => 'name',
        'password' => 'password_hash',
        'active'   => 'active',        // a column that is 1 for allowed users, or null if you have none
    ],

    'session' => [
        'idle_minutes'     => 480,     // signed out after this long without a request
        'absolute_minutes' => 10080,   // and always after 7 days
    ],
    'token_days' => 30,                // bearer tokens (programs only) live this long
    'login'   => ['max_failures' => 5, 'window_minutes' => 15, 'max_failures_per_ip' => 20],
    'history' => ['checkpoint_seconds' => 600, 'keep_auto' => 50],

    // Behind Cloudflare or a proxy? Name the header that carries the real visitor address (e.g. 'HTTP_CF_CONNECTING_IP').
    // Leave null unless the proxy is yours: anyone can fake the header when it is not.
    'trusted_ip_header' => null,

    // Optional: the heavy-jobs server on Railway (GLB/FBX export, bake). The web app only offers those buttons when it is set.
    'heavy_url' => null,

    // DWG -> DXF for the Import button. The API forwards the file to the converter server (workers/dwg-convert, runs ODA File Converter);
    // the key never reaches the browser. Leave url null to switch the feature off.
    'cad' => [
        'url'     => null,             // e.g. 'https://cad-analyzer-production-b3ad.up.railway.app'
        'key'     => null,             // the same value as CONVERT_API_KEY on Railway
        'max_mb'  => 30,
        'timeout' => 120,              // seconds
    ],

    'debug' => false,                  // true only on your own PC: puts the error text in the response
];
