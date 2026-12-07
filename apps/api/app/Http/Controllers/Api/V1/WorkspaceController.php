<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Support\DbGateway;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;

final class WorkspaceController extends Controller
{
    public function __construct(private readonly DbGateway $db) {}

    /** The workspaces the signed-in person belongs to, with their role in each (the web app picks one after login). */
    public function index(Request $r): JsonResponse
    {
        $rows = $this->db->select(
            'SELECT w.public_id, w.name, w.slug, m.role FROM workspaces w JOIN workspace_members m ON m.workspace_id = w.id
              WHERE m.user_id = :u AND w.deleted_at IS NULL ORDER BY w.name',
            ['u' => $r->user()->id]
        );
        return response()->json(['data' => array_map(static fn (array $w) => ['id' => $w['public_id'], 'name' => $w['name'], 'slug' => $w['slug'], 'role' => $w['role']], $rows)]);
    }
}
