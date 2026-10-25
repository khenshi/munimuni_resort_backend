FROM node:22-bookworm-slim

WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm install --global npm@10.9.2 && npm ci

COPY . .
ARG DIRECT_URL=postgresql://build:build@127.0.0.1:5432/build
ENV DIRECT_URL=$DIRECT_URL
RUN npm run build

ENV NODE_ENV=development
ENV HOST=0.0.0.0
ENV PORT=3001

EXPOSE 3001

CMD ["node", "dist/main"]
