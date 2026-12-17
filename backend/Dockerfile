FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
# Not npm ci: it refuses a package-lock.json from another npm version that leaves out optional entries
RUN npm install --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
USER node
CMD ["node", "dist/main.js"]
