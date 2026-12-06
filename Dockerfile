FROM node:24-bookworm-slim

# Pasang FFmpeg, Python3, yt-dlp, dan font untuk burn-in subtitle .ASS
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    python3 \
    python3-pip \
    ca-certificates \
    fonts-dejavu-core \
    fonts-liberation \
    && pip3 install --no-cache-dir --break-system-packages yt-dlp \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build \
    && mkdir -p /app/data /app/storage/uploads /app/storage/thumbnails /app/storage/renders /app/storage/subtitles \
    && chown -R node:node /app

# Hugging Face Spaces menjalankan container sebagai non-root (uid 1000 = user 'node') di port 7860
USER node

ENV NODE_ENV=production
ENV PORT=7860

EXPOSE 7860

CMD ["node", "server/index.js"]
