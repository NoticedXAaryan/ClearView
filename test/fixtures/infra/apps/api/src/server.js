const port = Number(process.env.PORT ?? 4100);
const { DATABASE_URL, REDIS_URL: redis } = process.env;
