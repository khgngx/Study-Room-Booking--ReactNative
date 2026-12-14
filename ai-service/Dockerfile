# Hugging Face Docker Space (or any container host). Listens on 7860, the port Spaces route to.
FROM node:24-slim

# ffmpeg decodes Android voice clips (AAC in MP4); WAV from iOS and the web needs nothing extra.
RUN apt-get update \
    && apt-get install --yes --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*

# Spaces run the container as uid 1000, which is the base image's `node` user.
WORKDIR /home/node/service
COPY --chown=1000:1000 package.json package-lock.json ./
# Install scripts only fetch optional CUDA builds; the CPU binaries ship inside the packages.
RUN npm ci --omit=dev --ignore-scripts
COPY --chown=1000:1000 src ./src

USER 1000
ENV NODE_ENV=production \
    PORT=7860 \
    AI_MODEL_CACHE_DIR=/home/node/models-cache
# Bake the Hub weights into the image so cold starts do not download them. This layer comes before
# the local models so retraining the intent classifier does not re-download ~700 MB.
RUN node src/warmup.ts

# Locally trained models (models/intent-classifier from ml/train_intent_classifier.py); may be empty,
# in which case the service falls back to zero-shot mDeBERTa for intent.
COPY --chown=1000:1000 models ./models

EXPOSE 7860
CMD ["node", "src/server.ts"]
