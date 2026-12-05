<?php

declare(strict_types=1);

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * The lean search card. Deliberately carries no contact fields (F-1) and only
 * the first image. Matches ListingItem in shared/src/index.ts -- the same shape
 * the Node reference's toListItem() produces.
 */
class ListingResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        return [
            'id'          => $this->id,
            'make'        => $this->make,
            'model'       => $this->model,
            'title'       => $this->full_name,
            'year'        => $this->manufacturing_year,
            'mileageKm'   => $this->mileage_km,
            'priceEur'    => $this->price_eur,
            'fuel'        => $this->fuel,
            'gearbox'     => $this->gearbox,
            'powerHp'     => $this->power_hp,
            'sellerType'  => $this->seller_type->value,
            'thumbnail'   => $this->image_urls[0] ?? null,
            'imageCount'  => $this->image_count,
            'city'        => $this->city,
            'country'     => $this->country,
            'publishedAt' => $this->published_at?->toIso8601String(),
        ];
    }
}
