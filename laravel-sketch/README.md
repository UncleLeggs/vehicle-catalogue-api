# Laravel sketch — the contact-privacy flow in PHP/Laravel

> **Honest framing.** I build in TypeScript/Node and Python; I have not used
> PHP/Laravel in production. I wrote this slice while ramping on the stack for
> the Luxauto application, to show that my backend design lands cleanly in
> Laravel — not to claim framework experience I don't have. It's a focused
> vertical, syntax-linted with `php -l` (PHP 8.3+), not a booted application.

It re-expresses one slice of the [Node reference backend](../server) — the
catalogue read + the **contact-privacy model** — in idiomatic Laravel 11, so the
same decisions are visible in the framework Luxauto actually runs. The two share
one contract: the shapes here match [`@luxauto/shared`](../shared), the same
types the Node server and the React client are checked against.

## The point: the security model, in the framework's grain

The whole reason contact handling is interesting (SECURITY.md **F-1**) is that a
client-side "hide the number until they click" does nothing — a scraper reads
the response body and never runs the UI. So the number must not be *in* the
payload. Laravel gives three natural places to enforce that, and this slice uses
all three:

| Concern | Where it lives here | Node counterpart |
|---|---|---|
| Contact columns never serialise by accident | `Listing::$hidden` | mapper omission |
| No contact fields in catalogue payloads | `ListingResource` / `ListingDetailResource` | `toListItem` / `toDetail` |
| Tiered reveal (dealer number vs. private relay + modelled proxy) | `ContactResource` | `toContact` |
| Reveal is a separate, tightly-throttled route | `routes/api.php` (`throttle:contact`) | per-route rate limit |
| Input validated before the handler | `SearchListingsRequest` / `RelayMessageRequest` | JSON-Schema validation |
| Flat-cost deep pagination | `Listing::scopeKeyset` (seek on `(published_at, id)`) | keyset repo query |
| Untrusted input is bound, never interpolated | Eloquent query builder | parameterised SQL |

A **professional** seller's contact reveals a direct business number; a
**private** seller's reveal returns a free in-app relay plus a *modelled*
call-masking proxy (shown, never a raw number). That rule is the one thing I'd
least want to get wrong, so it lives in exactly one class, `ContactResource`.

## Files

```
app/
  Enums/
    SellerType.php            professional | private
    ContactChannelKind.php    direct | relay | phone_proxy
  Models/
    Listing.php               $hidden contact cols; active/keyset/filter scopes
    RelayMessage.php           a buyer message queued through the platform
  Http/
    Requests/
      SearchListingsRequest.php   query validation (mirrors schemas.ts)
      RelayMessageRequest.php     relay body validation
    Resources/
      ListingResource.php         lean card — no PII
      ListingDetailResource.php   rich detail — still no PII
      ContactResource.php         the tiered reveal (the security boundary)
    Controllers/
      ListingController.php       index (keyset) · show · contact · relay
routes/
  api.php                      public reads + throttled contact actions
composer.json                  laravel/framework ^11, PHP ^8.3
```

## How to turn this into a running app

This is deliberately just the domain slice, not a scaffolded project. To run it:

```bash
composer create-project laravel/laravel luxauto-php && cd luxauto-php
# copy app/ and routes/api.php over the generated ones, point .env at the
# same Postgres the Node server uses (the `listing` + `relay_message` tables),
# register a RateLimiter::for('contact', …) in AppServiceProvider, then:
php artisan serve
```

Because it reads the **same tables** as the Node backend, both services can run
against one database — a useful way to A/B the two implementations of the same
contract.
