// ================================================================
// КОНФИГУРАЦИЯ: только переменные окружения, значения по умолчанию
// ================================================================

export interface AppConfig {
  host: string;
  port: number;
  seedDemoData: boolean;
}

export const loadConfig = (env: NodeJS.ProcessEnv = process.env): AppConfig => ({
  host: env.HOST ?? '127.0.0.1',
  port: Number(env.PORT ?? 3000),
  seedDemoData: (env.SEED_DEMO_DATA ?? 'true').toLowerCase() !== 'false'
});