<?php

declare(strict_types=1);

namespace App\Services\Revisions;

class RevisionException extends \RuntimeException
{
    public function __construct(public readonly string $errorCode, string $message, public readonly int $httpStatus = 422, public readonly array $extra = [])
    {
        parent::__construct($message);
    }
}
