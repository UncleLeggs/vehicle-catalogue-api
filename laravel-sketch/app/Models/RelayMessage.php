<?php

declare(strict_types=1);

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Mirrors server/migrations/0003_relay.sql: a buyer's message to a seller,
 *  queued through the platform so no number is ever exchanged. */
class RelayMessage extends Model
{
    protected $table = 'relay_message';

    protected $fillable = ['seller_id', 'message', 'reply_to'];

    public function listing(): BelongsTo
    {
        return $this->belongsTo(Listing::class);
    }
}
