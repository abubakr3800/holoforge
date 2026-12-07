<?php

declare(strict_types=1);

namespace App\Jobs;

use App\Services\Revisions\RevisionService;
use App\Services\Scene\SceneCodec;
use App\Services\Scene\SceneMigrator;
use App\Support\DbGateway;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Storage;

/**
 * PHP-native formats (json, json_v1) are produced here. Heavy formats (glb, glb_web, fbx, unity, hfpack) are handed to the
 * Node/Blender workers: this job marks them 'running' and publishes the job id on the `hf:exports` Redis stream
 * (contract in docs/EXPORT_WORKER.md). Workers write the result asset and call back.
 */
final class RunExportJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 2;
    public int $timeout = 120;

    public function __construct(public readonly int $jobId) {}

    public function handle(DbGateway $db, RevisionService $revisions): void
    {
        $j = $db->selectOne('SELECT id, project_id, revision_id, format FROM export_jobs WHERE id = :id AND status = \'queued\'', ['id' => $this->jobId]);
        if (!$j) { return; }
        $db->statement('UPDATE export_jobs SET status = \'running\', started_at = NOW(3) WHERE id = :id', ['id' => $j['id']]);

        if (!in_array($j['format'], ['json', 'json_v1'], true)) {
            \Illuminate\Support\Facades\Redis::xadd('hf:exports', '*', ['job' => (string) $j['id'], 'format' => $j['format']]);
            return;
        }
        try {
            $rev = $db->selectOne('SELECT number FROM project_revisions WHERE id = :id', ['id' => $j['revision_id']]);
            $scene = $revisions->loadRevision((int) $j['project_id'], (int) $rev['number']);
            if ($j['format'] === 'json_v1') { $scene = SceneMigrator::toV1($scene); }
            $bytes = json_encode($scene, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION | JSON_THROW_ON_ERROR);
            $sha = hash('sha256', $bytes);
            $key = sprintf('cas/%s/%s/%s.json', substr($sha, 0, 2), substr($sha, 2, 2), $sha);
            Storage::disk(config('holoforge.asset_disk'))->put($key, $bytes);
            $assetId = $db->insertGetId('INSERT INTO assets (sha256, mime, size_bytes, disk, storage_key) VALUES (UNHEX(:h), \'application/json\', :s, :d, :k) ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)',
                ['h' => $sha, 's' => strlen($bytes), 'd' => config('holoforge.asset_disk'), 'k' => $key]);
            $db->statement('INSERT IGNORE INTO workspace_assets (workspace_id, asset_id, kind, name) SELECT workspace_id, :a, \'other\', CONCAT(name, \'.json\') FROM projects WHERE id = :p', ['a' => $assetId, 'p' => $j['project_id']]);
            $db->statement('UPDATE export_jobs SET status = \'succeeded\', result_asset_id = :a, finished_at = NOW(3) WHERE id = :id', ['a' => $assetId, 'id' => $j['id']]);
        } catch (\Throwable $e) {
            $db->statement('UPDATE export_jobs SET status = \'failed\', error = :e, finished_at = NOW(3) WHERE id = :id', ['e' => mb_substr($e->getMessage(), 0, 1000), 'id' => $j['id']]);
            throw $e;
        }
    }
}
