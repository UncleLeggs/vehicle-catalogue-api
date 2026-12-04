<?php

declare(strict_types=1);

namespace App\Models;

use App\Enums\SellerType;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Mirrors server/migrations/0001_schema.sql.
 *
 * Privacy invariant (SECURITY.md F-1): the contact columns exist on the row but
 * are $hidden, so they can never be serialised into a catalogue payload by
 * accident. The one place allowed to read them is ContactResource, which
 * decides -- per seller type -- whether to expose a number at all. This is the
 * same boundary the Node reference draws in server/src/mappers.ts.
 */
class Listing extends Model
{
    protected $table = 'listing';

    public $timestamps = false;

    /** Defense in depth: contact columns never serialise with the model itself. */
    protected $hidden = ['garage_phone', 'garage_website', 'seller_id'];

    protected $casts = [
        'seller_type'        => SellerType::class,
        'options'            => 'array',
        'image_urls'         => 'array',
        'vat_recoverable'    => 'boolean',
        'published_at'       => 'datetime',
        'price_eur'          => 'integer',
        'mileage_km'         => 'integer',
        'manufacturing_year' => 'integer',
        'power_hp'           => 'integer',
        'cubic_capacity'     => 'integer',
        'number_of_places'   => 'integer',
        'image_count'        => 'integer',
    ];

    public function relayMessages(): HasMany
    {
        return $this->hasMany(RelayMessage::class);
    }

    /** Only active listings are ever public. */
    public function scopeActive(Builder $q): Builder
    {
        return $q->where('status', 'Active');
    }

    /**
     * Keyset ("seek") pagination on (published_at, id) -- the same strategy as
     * server/src/repo/listings.repo.ts. Cost stays flat at any depth, unlike
     * OFFSET. $after is the decoded cursor: ['t' => ISO-8601, 'id' => int].
     */
    public function scopeKeyset(Builder $q, ?array $after, int $limit): Builder
    {
        if ($after !== null) {
            $q->where(function (Builder $w) use ($after): void {
                $w->where('published_at', '<', $after['t'])
                    ->orWhere(function (Builder $e) use ($after): void {
                        $e->where('published_at', '=', $after['t'])
                            ->where('id', '<', $after['id']);
                    });
            });
        }

        return $q->orderByDesc('published_at')
            ->orderByDesc('id')
            ->limit($limit);
    }

    /**
     * Catalogue filters. Every value is bound by the query builder, never
     * interpolated -- the Eloquent equivalent of the parameterised SQL in the
     * Node repo (F-2).
     *
     * @param  array<string, mixed>  $f
     */
    public function scopeApplyFilters(Builder $q, array $f): Builder
    {
        return $q
            ->when($f['make'] ?? null, fn (Builder $w, string $v) => $w->where('make', $v))
            ->when($f['fuel'] ?? null, fn (Builder $w, string $v) => $w->where('fuel', $v))
            ->when($f['transaction'] ?? null, fn (Builder $w, string $v) => $w->where('transaction_type', $v))
            ->when($f['priceMin'] ?? null, fn (Builder $w, int $v) => $w->where('price_eur', '>=', $v))
            ->when($f['priceMax'] ?? null, fn (Builder $w, int $v) => $w->where('price_eur', '<=', $v))
            ->when($f['yearMin'] ?? null, fn (Builder $w, int $v) => $w->where('manufacturing_year', '>=', $v))
            ->when($f['q'] ?? null, fn (Builder $w, string $v) => $w->whereFullText(['make', 'model', 'full_name', 'description'], $v));
    }
}
