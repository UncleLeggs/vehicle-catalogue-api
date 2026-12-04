# Node 24 runs the TypeScript sources directly via native type-stripping (no
# flag needed), so there is no build step and no compiled output to ship.
FROM node:24-alpine

# postgresql-client provides psql for `npm run db:schema`.
RUN apk add --no-cache postgresql-client

WORKDIR /app

# Install dependencies first for better layer caching.
COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund

# Then the source.
COPY . .

ENV NODE_ENV=production
EXPOSE 8080
CMD ["npm", "start"]
