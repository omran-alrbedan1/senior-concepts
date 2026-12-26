FROM node:22-alpine

RUN apk add --no-cache postgresql-client

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

ARG SENTRY_RELEASE=unknown
ENV NODE_ENV=production
ENV BACKUP_DIRECTORY=/app/backups
ENV SENTRY_RELEASE=${SENTRY_RELEASE}

RUN mkdir -p /app/backups /app/logs

EXPOSE 3100

CMD ["node", "dist/main"]
