FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DATA_DIR=/data
RUN install -d -o 1000 -g 1000 -m 0700 /data && touch /data/.volume-initialized
COPY --chown=1000:1000 package.json server.mjs ./
COPY --chown=1000:1000 public/ public/
COPY --chown=1000:1000 lib/ lib/
COPY --chown=1000:1000 ops/backup.mjs ops/smoke.mjs ops/
USER 1000:1000
HEALTHCHECK --interval=20s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node","-e","fetch('http://127.0.0.1:3000/healthz',{signal:AbortSignal.timeout(3500)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "server.mjs"]
