<?php

declare(strict_types=1);

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/** Mirrors relayMessageBodySchema in server/src/schemas.ts. */
class RelayMessageRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'message' => ['required', 'string', 'min:1', 'max:2000'],
            // The buyer's own contact, shared only if they choose to.
            'replyTo' => ['sometimes', 'string', 'max:200'],
        ];
    }
}
