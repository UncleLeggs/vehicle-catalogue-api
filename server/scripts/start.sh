#!/bin/sh
# Container entrypoint for the demo deploy: apply migrations and load the
# synthetic sample (both idempotent), then start the API. Kept as a script so
# the startup sequence lives in the image's CMD rather than in a host's command
# string -- some platforms (e.g. Render) don't run a compound `sh -c "a && b"`
# command the way a shell would, which fails with "not found" (exit 127).
set -e

npm run db:migrate
npm run db:seed
exec npm start
