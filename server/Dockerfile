# Node 24 runs the TypeScript sources directly via native type-stripping (no
# flag needed), so there is no build step and no compiled output to ship.
FROM node:24-alpine

WORKDIR /app

# Install dependencies first for better layer caching. Use the lockfile.
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev --no-audit --no-fund

# Then the source.
COPY . .

# Drop privileges: the `node` user ships with the image.
USER node

ENV NODE_ENV=production
EXPOSE 8080

# Liveness probe using Node's built-in fetch (no curl in the base image).
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npm", "start"]
