<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;

/** AR/EN switch, server side: ?lang= > user's saved locale > Accept-Language > en. */
final class SetLocale
{
    public function handle(Request $request, Closure $next)
    {
        $allowed = config('holoforge.locales');
        $pick = $request->query('lang') ?: $request->user()?->locale ?: $request->getPreferredLanguage($allowed) ?: 'en';
        app()->setLocale(in_array($pick, $allowed, true) ? $pick : 'en');
        $response = $next($request);
        $response->headers->set('Content-Language', app()->getLocale());
        return $response;
    }
}
