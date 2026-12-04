-- 0002_indexes: one index per query the API runs. An index no query uses is
-- pure write-amplification, so every one here has a named consumer.

-- 1) Default feed: active listings, newest first, keyset-paginated.
--    Partial (status='Active') keeps it small and hot; the (published_at DESC,
--    id DESC) order lets the keyset row-comparison walk the index with no sort
--    and no growing OFFSET scan.
CREATE INDEX idx_listing_active_feed
    ON listing (published_at DESC, id DESC)
    WHERE status = 'Active';

-- 2) Secondary sorts (offset-paginated, bounded), each with id as tiebreaker.
CREATE INDEX idx_listing_price   ON listing (price_eur, id)        WHERE status = 'Active';
CREATE INDEX idx_listing_mileage ON listing (mileage_km, id)       WHERE status = 'Active';
CREATE INDEX idx_listing_year    ON listing (manufacturing_year DESC, id DESC) WHERE status = 'Active';

-- 3) High-selectivity equality facets. make is the most common filter and is
--    frequently combined with price, so give that pair a composite.
CREATE INDEX idx_listing_make_price ON listing (make, price_eur) WHERE status = 'Active';
CREATE INDEX idx_listing_type       ON listing (vehicle_type, transaction_type) WHERE status = 'Active';
CREATE INDEX idx_listing_fuel       ON listing (fuel)    WHERE status = 'Active';
CREATE INDEX idx_listing_gearbox    ON listing (gearbox) WHERE status = 'Active';

-- 4) "Has all of these options" -> options @> ARRAY[...]. GIN for array containment.
CREATE INDEX idx_listing_options ON listing USING gin (options);

-- 5) Typeahead on make/model ("mer" -> Mercedes). Trigram GIN serves ILIKE
--    '%...%' and similarity() without a leading-anchor requirement.
CREATE INDEX idx_listing_make_trgm  ON listing USING gin (make  gin_trgm_ops);
CREATE INDEX idx_listing_model_trgm ON listing USING gin (model gin_trgm_ops);

-- 6) Free-text search (?q=): full-text over the generated tsvector.
CREATE INDEX idx_listing_search ON listing USING gin (search_vector);
