# Build context: research/powerlifting-judge
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg python3 python3-venv zip fonts-dejavu-core libgl1 libglib2.0-0 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY server/requirements.txt /tmp/requirements.txt
RUN python3 -m venv /opt/pose && /opt/pose/bin/pip install --no-cache-dir -r /tmp/requirements.txt
ENV PATH="/opt/pose/bin:$PATH"
COPY src/ ./src/
COPY server/ ./server/
USER node
EXPOSE 8789
# Runtime supplies a private service token and the approved, hash-pinned model file.
CMD ["node","server/http.mjs"]
