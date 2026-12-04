-- 0003_relay: the free in-app contact relay (SECURITY.md F-1).
--
-- A buyer messages a private seller THROUGH the platform instead of being given
-- the seller's number. The seller's number is never served, and the buyer's own
-- contact is shared only if they choose to include it. Zero telephony cost --
-- this is the default private-seller channel; paid call-masking is the opt-in
-- alternative (modeled, not provisioned).

CREATE TABLE relay_message (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    listing_id  bigint      NOT NULL REFERENCES listing(id),
    seller_id   bigint,
    body        text        NOT NULL,
    reply_to    text,                      -- optional contact the buyer chooses to share back
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_relay_message_listing ON relay_message (listing_id, created_at DESC);

COMMENT ON TABLE relay_message IS
    'Buyer->seller messages via the free in-app relay (SECURITY.md F-1); the seller''s number is never served.';
