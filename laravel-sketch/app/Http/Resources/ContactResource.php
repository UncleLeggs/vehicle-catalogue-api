<?php

declare(strict_types=1);

namespace App\Http\Resources;

use App\Enums\ContactChannelKind;
use App\Enums\SellerType;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * The security model, in one place -- the direct counterpart of toContact() in
 * server/src/mappers.ts.
 *
 *   - A PROFESSIONAL seller exposes a direct business number (it is already
 *     public on the dealer's own page).
 *   - A PRIVATE seller NEVER exposes a number. The buyer gets a free in-app
 *     relay, plus a modelled call-masking proxy channel (shown, not
 *     provisioned) so the design is explicit about the paid option.
 *
 * This is the only class permitted to read the model's $hidden contact columns,
 * and it still refuses to emit a raw number for a private seller.
 */
class ContactResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        $professional = $this->seller_type === SellerType::Professional;

        return [
            'sellerType' => $this->seller_type->value,
            'name'       => $professional ? $this->garage_name : null,
            'options'    => $professional ? $this->directChannels() : $this->gatedChannels(),
        ];
    }

    /** @return list<array<string, mixed>> */
    private function directChannels(): array
    {
        return [[
            'channel'   => ContactChannelKind::Direct->value,
            'available' => true,
            'reason'    => 'Business contact, published by the dealer.',
            'phone'     => $this->garage_phone,
            'website'   => $this->garage_website,
        ]];
    }

    /** @return list<array<string, mixed>> */
    private function gatedChannels(): array
    {
        return [
            [
                'channel'   => ContactChannelKind::Relay->value,
                'available' => true,
                'reason'    => 'Message the seller through the platform; no number is shared.',
                'endpoint'  => "/v1/listings/{$this->id}/contact/message",
            ],
            [
                'channel'   => ContactChannelKind::PhoneProxy->value,
                'available' => false,
                'modeled'   => true,
                'reason'    => 'A masking proxy would connect the call without revealing the number (modelled, not provisioned).',
            ],
        ];
    }
}
