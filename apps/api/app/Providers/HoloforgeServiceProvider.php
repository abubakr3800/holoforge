<?php

declare(strict_types=1);

namespace App\Providers;

use App\Services\Builder\BuilderService;
use App\Services\Revisions\RevisionService;
use App\Support\DbGateway;
use App\Support\LaravelDb;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\ServiceProvider;

final class HoloforgeServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->app->bind(DbGateway::class, fn () => new LaravelDb(DB::connection()));
        $this->app->bind(RevisionService::class, fn ($app) => new RevisionService($app->make(DbGateway::class)));
        $this->app->bind(BuilderService::class, fn ($app) => new BuilderService($app->make(DbGateway::class), (int) config('holoforge.builder_checkpoint_seconds', 600), (int) config('holoforge.builder_keep_auto', 50)));
    }
}
