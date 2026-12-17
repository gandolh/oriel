FROM node:26.15.0-slim AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc tsconfig.base.json tsconfig.json ./
COPY vendor/house-style/tsconfig.base.json vendor/house-style/tsconfig.base.json
COPY shared/package.json shared/tsconfig.json shared/
COPY server/package.json server/tsconfig.json server/
COPY web/package.json web/
RUN npm ci --ignore-scripts
COPY shared shared
COPY server server
COPY web web
RUN npm run build

FROM node:26.15.0-slim
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci --omit=dev --ignore-scripts --workspace @oriel/server --include-workspace-root=false
COPY --from=build /app/shared/dist shared/dist
COPY --from=build /app/server/dist server/dist
COPY --from=build /app/web/dist web/dist
COPY server/vendor server/vendor
RUN mkdir /state && chown 1000:1000 /state
USER 1000:1000
EXPOSE 7691
CMD ["node", "server/dist/server.js"]
