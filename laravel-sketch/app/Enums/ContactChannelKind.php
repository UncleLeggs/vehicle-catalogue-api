<?php

declare(strict_types=1);

namespace App\Enums;

/** Mirrors ContactChannelKind in shared/src/index.ts. */
enum ContactChannelKind: string
{
    case Direct = 'direct';
    case Relay = 'relay';
    case PhoneProxy = 'phone_proxy';
}
