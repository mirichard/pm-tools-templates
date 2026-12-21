# Multi-stage build for production
# Node 24 (Active LTS as of 2026-09-21; node:20 is now past its end-of-life
# date per nodejs/Release's schedule.json) to match the rest of the repo's
# CI runtime.
FROM node:24-alpine AS builder

# Set working directory
WORKDIR /app
RUN test "$(id -u node)" = 1000 && test "$(id -g node)" = 1000 && chown 1000:1000 /app
USER 1000:1000

# Copy package files
COPY --chown=node:node package*.json ./

# Install dependencies
RUN npm ci --omit=dev

# Copy source code
COPY --chown=node:node . .

# Build the application
RUN npm run build

# Production stage
FROM nginx:alpine AS production

# Copy built application
COPY --from=builder /app/dist /usr/share/nginx/html

# Copy nginx configuration
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Use a non-privileged port and runtime directory. The Compose proxy retains port 80.
RUN sed -i '/^user[[:space:]]/d; s@^[[:space:]]*pid[[:space:]].*;@pid /tmp/nginx.pid;@' /etc/nginx/nginx.conf \
  && sed -i 's/listen 80;/listen 8080;/' /etc/nginx/conf.d/default.conf \
  && test "$(id -u nginx)" = 101 && test "$(id -g nginx)" = 101 \
  && chown -R 101:101 /var/cache/nginx
USER 101:101
EXPOSE 8080

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/health"]

# Start nginx
CMD ["nginx", "-g", "daemon off;"]

# Development stage
FROM node:24-alpine AS development

WORKDIR /app
RUN test "$(id -u node)" = 1000 && test "$(id -g node)" = 1000 && chown 1000:1000 /app
USER 1000:1000

# Copy package files
COPY --chown=node:node package*.json ./

# Install all dependencies (including dev dependencies)
RUN npm ci

# Copy source code
COPY --chown=node:node . .

# Expose port
EXPOSE 3000

# Start development server
CMD ["npm", "run", "dev"]
