<?php

// The web app (Vite dev server, or your own domain) calls the API from another origin. Tokens travel in the Authorization header, not in cookies,
// so credentials are off. Set HF_CORS_ORIGINS to a comma-separated list for production, for example "https://builder.example.com".
return [
    'paths' => ['api/*'],
    'allowed_methods' => ['*'],
    'allowed_origins' => array_values(array_filter(array_map('trim', explode(',', (string) env('HF_CORS_ORIGINS', 'http://localhost:5173,http://127.0.0.1:5173'))))),
    'allowed_origins_patterns' => [],
    'allowed_headers' => ['*'],
    'exposed_headers' => ['ETag'],
    'max_age' => 600,
    'supports_credentials' => false,
];
