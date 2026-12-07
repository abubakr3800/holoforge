<?php

declare(strict_types=1);

namespace App\Services\Builder;

/** A refused builder request. `errorCode` is stable text for the web app; `status` is the HTTP status; `extra` is merged into the JSON body. */
final class BuilderException extends \RuntimeException
{
    /** @param array<string,mixed> $extra */
    public function __construct(public readonly string $errorCode, public readonly int $status, string $message = '', public readonly array $extra = [])
    {
        parent::__construct($message !== '' ? $message : $errorCode);
    }
}
