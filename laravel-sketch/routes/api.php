<?php

declare(strict_types=1);

use App\Http\Controllers\ListingController;
use Illuminate\Support\Facades\Route;

/*
 * Mirrors server/src/routes. All reads are public and cacheable; the two contact
 * actions sit behind a much tighter throttle than the catalogue -- the Laravel
 * analogue of the per-route rate limit on the Node reveal endpoint (F-3).
 *
 * The `contact` limiter is registered in a RateLimiter::for('contact', ...) in a
 * real app's AppServiceProvider; it is referenced here to show the intent.
 */
Route::prefix('v1')->group(function (): void {
    Route::get('listings', [ListingController::class, 'index']);
    Route::get('listings/{listing}', [ListingController::class, 'show']);

    Route::middleware('throttle:contact')->group(function (): void {
        Route::get('listings/{listing}/contact', [ListingController::class, 'contact']);
        Route::post('listings/{listing}/contact/message', [ListingController::class, 'relay']);
    });
});
