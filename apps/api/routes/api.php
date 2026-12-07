<?php

use App\Http\Controllers\Api\V1\{AssetController, AuthController, BuilderProjectController, ExportController, ProjectController, ProjectImportController, RevisionController, WorkspaceController};
use App\Http\Middleware\SetLocale;
use Illuminate\Support\Facades\Route;

Route::prefix('v1')->middleware([SetLocale::class])->group(function () {
    Route::post('auth/login', [AuthController::class, 'login'])->middleware('throttle:10,1,login');

    Route::middleware(['auth:sanctum', 'throttle:240,1'])->group(function () {
        Route::get('me', [AuthController::class, 'me']);
        Route::patch('me', [AuthController::class, 'update']);           // AR/EN switch persists here
        Route::post('auth/logout', [AuthController::class, 'logout']);

        Route::get('workspaces', [WorkspaceController::class, 'index']);

        // Environment Builder projects (docs/API_BUILDER.md)
        Route::get('workspaces/{workspace}/builder-projects', [BuilderProjectController::class, 'index']);
        Route::post('workspaces/{workspace}/builder-projects', [BuilderProjectController::class, 'store']);
        Route::get('builder-projects/{project}', [BuilderProjectController::class, 'show']);
        Route::put('builder-projects/{project}', [BuilderProjectController::class, 'save'])->middleware('throttle:120,1,builder-save');
        Route::patch('builder-projects/{project}', [BuilderProjectController::class, 'update']);
        Route::delete('builder-projects/{project}', [BuilderProjectController::class, 'destroy']);
        Route::post('builder-projects/{project}/duplicate', [BuilderProjectController::class, 'duplicate']);
        Route::get('builder-projects/{project}/revisions', [BuilderProjectController::class, 'revisions']);
        Route::post('builder-projects/{project}/revisions', [BuilderProjectController::class, 'checkpoint']);
        Route::get('builder-projects/{project}/revisions/{number}', [BuilderProjectController::class, 'revision'])->whereNumber('number');
        Route::post('builder-projects/{project}/revisions/{number}/restore', [BuilderProjectController::class, 'restore'])->whereNumber('number');

        // Projects menu
        Route::get('workspaces/{workspace}/projects', [ProjectController::class, 'index']);
        Route::post('workspaces/{workspace}/projects', [ProjectController::class, 'store']);
        Route::post('workspaces/{workspace}/projects/import', [ProjectImportController::class, 'store'])->middleware('throttle:20,1,import');
        Route::post('workspaces/{workspace}/assets', [AssetController::class, 'store'])->middleware('throttle:60,1,assets');

        Route::get('projects/{project}', [ProjectController::class, 'show']);
        Route::patch('projects/{project}', [ProjectController::class, 'update']);
        Route::delete('projects/{project}', [ProjectController::class, 'destroy']);
        Route::post('projects/{project}/duplicate', [ProjectController::class, 'duplicate']);

        // History, autosave, exports
        Route::get('projects/{project}/revisions', [RevisionController::class, 'index']);
        Route::post('projects/{project}/revisions', [RevisionController::class, 'store']);
        Route::get('projects/{project}/revisions/{number}', [RevisionController::class, 'show'])->whereNumber('number');
        Route::post('projects/{project}/revisions/{number}/restore', [RevisionController::class, 'restore'])->whereNumber('number');
        Route::put('projects/{project}/draft', [RevisionController::class, 'draft']);
        Route::post('projects/{project}/draft/checkpoint', [RevisionController::class, 'checkpoint']);
        Route::post('projects/{project}/exports', [ExportController::class, 'store'])->middleware('throttle:30,1,exports');
        Route::get('projects/{project}/exports/{export}', [ExportController::class, 'show']);

        Route::get('assets/{sha}', [AssetController::class, 'show']);
    });
});
