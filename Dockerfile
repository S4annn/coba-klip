FROM node:20-bookworm-slim

# Install FFmpeg, Python3, yt-dlp, dan font bersih untuk subtitle .ASS
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    python3 \
    python3-pip \
    curl \
    ca-certificates \
    fonts-dejavu-core \
    fonts-liberation \
    && pip3 install --no-cache-dir --break-system-packages yt-dlp \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3000

VOLUME ["/app/data", "/app/storage"]
EXPOSE 3000

CMD ["node", "server/index.js"]
