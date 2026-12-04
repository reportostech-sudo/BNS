FROM node:24-bookworm-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
WORKDIR /app
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --chown=node:node *.js ./
COPY --chown=node:node public ./public
COPY --chown=node:node db ./db
COPY --chown=node:node scripts/reset-password.js ./scripts/reset-password.js
COPY --chown=node:node scripts/check-email.js ./scripts/check-email.js
RUN mkdir -p /app/data/task-files /app/data/report-media /app/data/backups && chown -R node:node /app/data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=8s --start-period=60s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
