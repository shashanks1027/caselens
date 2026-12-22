import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/caselens'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  CLIENT_ORIGIN: z.string().default('http://localhost:5173'),
  CLAUDE_MODEL: z.string().default('claude-opus-5-6'),
  // Effort per task type: low | medium | high | xhigh | max
  CLAUDE_EFFORT_EXTRACT: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).default('medium'),
  CLAUDE_EFFORT_ANALYSIS: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).default('high'),
  CLAUDE_EFFORT_CHAT: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).default('medium'),
  // Server-side refusal fallbacks (Claude API only; turn off on Bedrock/Vertex/Foundry)
  CLAUDE_FALLBACKS: z
    .enum(['on', 'off'])
    .default('on')
    .transform((v) => v === 'on'),
  // Limits that keep a single document / case inside Claude's context window
  MAX_DOC_CHARS: z.coerce.number().int().positive().default(1_200_000),
  MAX_CORPUS_CHARS: z.coerce.number().int().positive().default(1_600_000),
});

const parsed = schema.safeParse({
  ...process.env,
  // Tests run without a real .env file
  JWT_SECRET: process.env.JWT_SECRET ?? (process.env.NODE_ENV === 'test' ? 'test-secret-test-secret-test-secret-1234' : undefined),
});

if (!parsed.success) {
  const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
  console.error(`Invalid environment configuration:\n${issues}\nSee server/.env.example`);
  process.exit(1);
}

export const config = parsed.data;
