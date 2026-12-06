FROM node:22-bookworm-slim

# Install FFmpeg, Python3, yt-dlp (+ yt-dlp-ejs untuk tantangan JS YouTube), dan font bold untuk burn-in subtitle .ASS di Linux
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    python3 \
    python3-pip \
    curl \
    ca-certificates \
    fontconfig \
    fonts-dejavu-core \
    fonts-liberation \
    && pip3 install --no-cache-dir --break-system-packages "yt-dlp[default]" bgutil-ytdlp-pot-provider \
    && fc-cache -fv \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build && mkdir -p /app/data /app/storage/uploads /app/storage/thumbnails /app/storage/renders /app/storage/subtitles && chmod -R 777 /app/data /app/storage

ENV NODE_ENV=production
ENV PORT=3000

VOLUME ["/app/data", "/app/storage"]
EXPOSE 3000

CMD ["node", "server/index.js"]
