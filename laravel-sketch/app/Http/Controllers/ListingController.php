<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Http\Requests\RelayMessageRequest;
use App\Http\Requests\SearchListingsRequest;
use App\Http\Resources\ContactResource;
use App\Http\Resources\ListingDetailResource;
use App\Http\Resources\ListingResource;
use App\Models\Listing;
use Illuminate\Http\JsonResponse;

/**
 * A Laravel 11 expression of the Node reference backend's catalogue + contact
 * endpoints (server/src/routes). The design decisions are identical:
 *   - no contact data in catalogue payloads (F-1),
 *   - a dedicated, rate-limited contact-reveal endpoint (F-3),
 *   - keyset pagination for the default feed.
 */
class ListingController extends Controller
{
    /** GET /v1/listings -- search + filters, keyset-paginated. */
    public function index(SearchListingsRequest $request): JsonResponse
    {
        $limit  = $request->integer('limit', 24);
        $cursor = $this->decodeCursor((string) $request->query('cursor', ''));

        // Fetch one extra row to learn whether a next page exists without a count.
        $rows = Listing::query()
            ->active()
            ->applyFilters($request->validated())
            ->keyset($cursor, $limit + 1)
            ->get();

        $hasMore = $rows->count() > $limit;
        $page    = $rows->take($limit);
        $last    = $page->last();

        return ListingResource::collection($page)
            ->additional([
                'paging' => [
                    'mode'       => 'keyset',
                    'limit'      => $limit,
                    'nextCursor' => $hasMore && $last !== null
                        ? $this->encodeCursor($last->published_at->toIso8601String(), (int) $last->id)
                        : null,
                ],
                'sort' => (string) $request->query('sort', 'recent'),
            ])
            ->response();
    }

    /** GET /v1/listings/{listing} -- detail, NO contact data. */
    public function show(Listing $listing): ListingDetailResource
    {
        abort_unless($listing->status === 'Active', 404, 'Listing not found');

        return new ListingDetailResource($listing);
    }

    /**
     * GET /v1/listings/{listing}/contact -- the only path to contact data, and
     * the most sensitive, so it is throttled far more tightly (see routes) and
     * served no-store.
     */
    public function contact(Listing $listing): JsonResponse
    {
        abort_unless($listing->status === 'Active', 404, 'Listing not found');

        return (new ContactResource($listing))
            ->response()
            ->header('Cache-Control', 'no-store');
    }

    /** POST /v1/listings/{listing}/contact/message -- free in-app relay. */
    public function relay(RelayMessageRequest $request, Listing $listing): JsonResponse
    {
        abort_unless($listing->status === 'Active', 404, 'Listing not found');

        $message = $listing->relayMessages()->create([
            'seller_id' => $listing->seller_id,
            'message'   => $request->validated('message'),
            'reply_to'  => $request->validated('replyTo'),
        ]);

        return response()
            ->json(['status' => 'queued', 'reference' => (int) $message->id], 202)
            ->header('Cache-Control', 'no-store');
    }

    private function encodeCursor(string $t, int $id): string
    {
        $json = json_encode(['t' => $t, 'id' => $id], JSON_THROW_ON_ERROR);

        return rtrim(strtr(base64_encode($json), '+/', '-_'), '=');
    }

    /** @return array{t: string, id: int}|null */
    private function decodeCursor(string $cursor): ?array
    {
        if ($cursor === '') {
            return null;
        }

        $json = base64_decode(strtr($cursor, '-_', '+/'), true);
        if ($json === false) {
            return null;
        }

        $data = json_decode($json, true);

        return is_array($data) && isset($data['t'], $data['id'])
            ? ['t' => (string) $data['t'], 'id' => (int) $data['id']]
            : null;
    }
}
