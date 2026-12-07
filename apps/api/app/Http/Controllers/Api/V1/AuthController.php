<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\Hash;

final class AuthController extends Controller
{
    /** Token login: used by the web app, the Unity importer (personal access token) and CLI tools. */
    public function login(Request $r): JsonResponse
    {
        $d = $r->validate(['email' => 'required|email', 'password' => 'required|string', 'device' => 'sometimes|string|max:60']);
        $u = User::where('email', $d['email'])->first();
        if (!$u || !Hash::check($d['password'], $u->password)) { return response()->json(['code' => 'bad_credentials', 'message' => __('auth.failed')], 422); }
        return response()->json(['token' => $u->createToken($d['device'] ?? 'web')->plainTextToken, 'user' => $this->shape($u)]);
    }

    public function me(Request $r): JsonResponse
    {
        return response()->json($this->shape($r->user()));
    }

    /** The AR/EN switch persists here (and digits preference: Western vs Arabic-Indic). */
    public function update(Request $r): JsonResponse
    {
        $d = $r->validate(['locale' => 'sometimes|in:ar,en', 'digits' => 'sometimes|in:latn,arab', 'name' => 'sometimes|string|max:160']);
        $r->user()->forceFill($d)->save();
        return response()->json($this->shape($r->user()->fresh()));
    }

    public function logout(Request $r): JsonResponse
    {
        $r->user()->currentAccessToken()?->delete();
        return response()->json(['ok' => true]);
    }

    private function shape(User $u): array
    {
        return ['id' => $u->public_id, 'name' => $u->name, 'email' => $u->email, 'locale' => $u->locale, 'digits' => $u->digits];
    }
}
