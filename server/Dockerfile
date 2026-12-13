# BuildSite 360 API. Build from the REPO ROOT (npm workspaces share one lockfile):
#   docker build -f server/Dockerfile -t buildsite360-api .
#
# A container rather than a plain Node runtime because the API shells out to
# ffmpeg (camera relay, clip recording), which Node-only hosts don't provide.
FROM node:20-bookworm-slim

# ffmpeg for cameras/clips; openssl + ca-certificates for Prisma's engine and TLS.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Manifests first so dependency installs are cached between code changes.
# Every workspace's package.json must exist for `npm ci` to accept the lockfile.
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY client/package.json client/
# Includes devDependencies on purpose: the Prisma CLI runs migrations at start.
RUN npm ci --workspace=server --include-workspace-root

COPY server/ server/
RUN npx prisma generate --schema server/prisma/schema.prisma

ENV NODE_ENV=production
WORKDIR /app/server
EXPOSE 3000

# Apply pending migrations, then start. Running migrate on every start is safe
# (it only applies what is missing) and works on hosts without a separate
# pre-deploy step.
CMD ["sh", "-c", "npx prisma migrate deploy && node src/index.js"]
