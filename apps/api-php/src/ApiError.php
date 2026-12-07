<?php
declare(strict_types=1);
namespace Hf;

/** A refused request. `code` is stable text the web app reads; `status` is the HTTP status; `extra` is merged into the JSON body. */
final class ApiError extends \RuntimeException
{
    /** @param array<string,mixed> $extra */
    public function __construct(public readonly string $errorCode, public readonly int $status, string $message = '', public readonly array $extra = [])
    {
        parent::__construct($message !== '' ? $message : $errorCode);
    }
}
