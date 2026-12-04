<?php

declare(strict_types=1);

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * Mirrors server/src/schemas.ts. Every query param is validated before the
 * controller runs; anything malformed or out of range is a clean 422 (the
 * Laravel analogue of the Node app's 400 {"error": "..."}), so untrusted input
 * never reaches the query grammar (F-2).
 */
class SearchListingsRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'q'           => ['sometimes', 'string', 'max:80'],
            'make'        => ['sometimes', 'string', 'max:64', 'regex:/^[\p{L}\p{N} .,_\/+-]*$/u'],
            'fuel'        => ['sometimes', 'string', 'max:64'],
            'transaction' => ['sometimes', Rule::in(['sale', 'leasing', 'rent'])],
            'priceMin'    => ['sometimes', 'integer', 'min:0', 'max:100000000'],
            'priceMax'    => ['sometimes', 'integer', 'min:0', 'max:100000000'],
            'yearMin'     => ['sometimes', 'integer', 'min:1900', 'max:2100'],
            'sort'        => ['sometimes', Rule::in(['recent', 'price_asc', 'price_desc', 'mileage_asc', 'year_desc'])],
            'limit'       => ['sometimes', 'integer', 'min:1', 'max:100'],
            'cursor'      => ['sometimes', 'string', 'max:128', 'regex:/^[A-Za-z0-9_-]+$/'],
        ];
    }
}
