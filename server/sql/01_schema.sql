-- Luxauto reference schema.
--
-- One wide, denormalised `listing` table. A classifieds catalogue is
-- read-almost-only and queried by many optional facets at once; a star schema
-- would add joins to every search for no write-side benefit at this scale.
-- Normalise later if/when sellers, makes or media grow their own lifecycles.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_trgm;  -- trigram indexes for make/model typeahead

DROP TABLE IF EXISTS listing CASCADE;

CREATE TABLE listing (
    id                      bigint PRIMARY KEY,
    url                     text        NOT NULL,

    -- Taxonomy
    vehicle_type            text        NOT NULL,         -- voiture, moto, utilitaire, ...
    transaction_type        text        NOT NULL,         -- sale | leasing | rent
    category                text,                          -- berline, tout_terrain_suv, ...

    -- Identity
    make                    text,
    model                   text,
    full_name               text,
    specification           text,

    -- Specs
    manufacturing_year      smallint,
    manufacturing_date      date,
    mileage_km              integer     CHECK (mileage_km   >= 0),
    price_eur               integer     CHECK (price_eur    >= 0),   -- NULL = "price on request"
    strikethrough_price_eur integer     CHECK (strikethrough_price_eur >= 0),
    vat_recoverable         boolean,
    fuel                    text,
    gearbox                 text,
    cubic_capacity          integer     CHECK (cubic_capacity >= 0),
    power_hp                integer     CHECK (power_hp     >= 0),
    external_color          text,
    number_of_places        smallint    CHECK (number_of_places >= 0),
    options                 text[]      NOT NULL DEFAULT '{}',

    -- Listing lifecycle
    listing_format          text,
    status                  text        NOT NULL DEFAULT 'Active',
    published_at            timestamptz,

    -- Seller. Private sellers' personal contact details are never stored
    -- (see SECURITY.md F-1); the CHECK makes that an enforced invariant, not
    -- a convention a future writer can quietly break.
    seller_type             text        NOT NULL CHECK (seller_type IN ('professional','private')),
    seller_id               bigint,
    garage_name             text,
    garage_phone            text,
    garage_website          text,
    CONSTRAINT private_sellers_have_no_stored_contact CHECK (
        seller_type = 'professional'
        OR (garage_phone IS NULL AND garage_website IS NULL)
    ),

    -- Location
    city                    text,
    zip_code                text,
    country                 text,

    -- Content
    description             text,
    image_count             integer     NOT NULL DEFAULT 0,
    image_urls              text[]      NOT NULL DEFAULT '{}',

    scraped_at              timestamptz,

    -- Free-text search surface. Generated + STORED so reads never recompute it
    -- and the GIN index in 02_indexes.sql can cover it directly.
    search_vector           tsvector GENERATED ALWAYS AS (
        to_tsvector('simple',
            coalesce(make,'')         || ' ' ||
            coalesce(model,'')        || ' ' ||
            coalesce(full_name,'')    || ' ' ||
            coalesce(specification,'')
        )
    ) STORED
);

COMMENT ON TABLE  listing IS 'Vehicle classifieds, one row per public listing.';
COMMENT ON COLUMN listing.price_eur IS 'NULL means price-on-request, not free.';
COMMENT ON CONSTRAINT private_sellers_have_no_stored_contact ON listing IS
    'SECURITY.md F-1: private individuals'' phone/website are never persisted.';

COMMIT;
