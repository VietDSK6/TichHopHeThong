import { z } from 'zod';

/** Parse process.env once at startup; a bad value stops the service with a clear message. */
export function parseEnv<T extends z.ZodType>(schema: T, env: NodeJS.ProcessEnv): z.infer<T> {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment: ${issues.join('; ')}`);
  }
  return parsed.data;
}

export const brokerEnv = z.object({
  RABBITMQ_HOST: z.string().min(1).default('127.0.0.1'),
  RABBITMQ_PORT: z.coerce.number().int().positive().default(5672),
  RABBITMQ_USER: z.string().min(1),
  RABBITMQ_PASSWORD: z.string().min(1),
});

/** Test-only fault gates. compose.test.yaml is the only place that turns them on. */
export const testGatesEnv = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

export const toBroker = (
  env: z.infer<typeof brokerEnv>,
): { hostname: string; port: number; username: string; password: string } => ({
  hostname: env.RABBITMQ_HOST,
  port: env.RABBITMQ_PORT,
  username: env.RABBITMQ_USER,
  password: env.RABBITMQ_PASSWORD,
});
