<?php

declare(strict_types=1);

namespace App\Http\Resources;

use App\Enums\SellerType;
use Illuminate\Http\Request;

/**
 * Full detail: richer specs and media, still NO phone/website (F-1). Extends the
 * card with the heavier fields, matching ListingDetail in shared/src/index.ts.
 * A business name is shown only for professional sellers.
 */
class ListingDetailResource extends ListingResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        return array_merge(parent::toArray($request), [
            'specification'  => $this->specification,
            'category'       => $this->category,
            'cubicCapacity'  => $this->cubic_capacity,
            'externalColor'  => $this->external_color,
            'numberOfPlaces' => $this->number_of_places,
            'vatRecoverable' => $this->vat_recoverable,
            'options'        => $this->options ?? [],
            'description'    => $this->description,
            'images'         => $this->image_urls ?? [],
            'zipCode'        => $this->zip_code,
            'sellerName'     => $this->seller_type === SellerType::Professional ? $this->garage_name : null,
        ]);
    }
}
