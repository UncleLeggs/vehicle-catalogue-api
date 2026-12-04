<?php

declare(strict_types=1);

namespace App\Enums;

/** Mirrors SellerType in shared/src/index.ts. */
enum SellerType: string
{
    case Professional = 'professional';
    case Private = 'private';
}
