<?php

return [
    'schema_path'       => env('HF_SCHEMA_PATH', base_path('../../packages/schema/schema/project.v2.schema.json')),
    'asset_disk'        => env('HF_ASSET_DISK', 'local'),
    'max_import_bytes'  => (int) env('HF_MAX_IMPORT_BYTES', 25 * 1024 * 1024),
    'max_asset_bytes'   => (int) env('HF_MAX_ASSET_BYTES', 200 * 1024 * 1024),
    'asset_mimes'       => [
        'image/png' => 'png', 'image/jpeg' => 'jpg', 'image/webp' => 'webp', 'image/ktx2' => 'ktx2',
        'model/gltf-binary' => 'glb', 'application/octet-stream' => 'bin', 'text/plain' => 'txt', 'application/json' => 'json',
    ],
    'export_ttl_days'   => 14,
    // Environment Builder history: one automatic checkpoint per this many seconds of editing, newest N kept.
    'builder_checkpoint_seconds' => (int) env('HF_BUILDER_CHECKPOINT_SECONDS', 600),
    'builder_keep_auto'          => (int) env('HF_BUILDER_KEEP_AUTO', 50),
    'locales'           => ['ar', 'en'],
];
