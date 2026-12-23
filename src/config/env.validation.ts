type Env = {
  NODE_ENV: string;
  PORT: number;
  DATABASE_URL: string;
  JWT_SECRET: string;
  JWT_EXPIRES_IN: string;
  BCRYPT_ROUNDS: number;
  REDIS_URL?: string;
  CACHE_TTL_SECONDS: number;
  LOG_LEVEL: string;
};

export function validateEnv(config: Record<string, unknown>): Env {
  const required = ['DATABASE_URL', 'JWT_SECRET'] as const;
  for (const key of required) {
    if (!config[key] || String(config[key]).trim() === '') {
      throw new Error(`Missing required environment variable: ${key}`);
    }
  }

  return {
    NODE_ENV: String(config.NODE_ENV ?? 'development'),
    PORT: Number(config.PORT ?? 3000),
    DATABASE_URL: String(config.DATABASE_URL),
    JWT_SECRET: String(config.JWT_SECRET),
    JWT_EXPIRES_IN: String(config.JWT_EXPIRES_IN ?? '8h'),
    BCRYPT_ROUNDS: Number(config.BCRYPT_ROUNDS ?? 10),
    REDIS_URL: config.REDIS_URL ? String(config.REDIS_URL) : undefined,
    CACHE_TTL_SECONDS: Number(config.CACHE_TTL_SECONDS ?? 15),
    LOG_LEVEL: String(config.LOG_LEVEL ?? 'info'),
  };
}
