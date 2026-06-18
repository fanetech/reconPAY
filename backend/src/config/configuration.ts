/**
 * Centralised configuration. All values come from environment variables
 * (never hard-coded). Defaults are dev-friendly only.
 */
export interface AppConfig {
  port: number;
  corsOrigin: string;
  aiServiceUrl: string;
}

export default (): AppConfig => ({
  port: parseInt(process.env.PORT ?? '3001', 10),
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:3000',
  aiServiceUrl: process.env.AI_SERVICE_URL ?? 'http://localhost:8000',
});
