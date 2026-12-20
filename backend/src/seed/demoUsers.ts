/**
 * Loads infra/keycloak/demo-users.json, the single source of the demo users shared with the
 * Keycloak realm generator, and validates its shape.
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { z } from 'zod';

const planId = z.enum(['basic', 'standard', 'premium']);

const demoUserSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  firstName: z.string(),
  lastName: z.string(),
  country: z.enum(['FI', 'SE']),
  staffRoles: z.array(z.string()).default([]),
  account: z
    .object({
      plan: planId,
      status: z.enum(['active', 'past_due', 'cancelled']).optional(),
      profiles: z
        .array(
          z.object({
            name: z.string().min(1).max(40),
            displayLanguage: z.string(),
            subtitleLanguage: z.string().nullable(),
            isKids: z.boolean().optional(),
          }),
        )
        .min(1)
        .max(3),
      card: z.object({ brand: z.string(), last4: z.string().regex(/^\d{4}$/), expMonth: z.number().int(), expYear: z.number().int() }),
      invoicePlans: z.array(planId).min(1),
    })
    .optional(),
});

export type DemoUser = z.infer<typeof demoUserSchema>;

/**
 * Reads and validates the demo-users file.
 * @param path - path to demo-users.json (relative paths are resolved from the current directory)
 * @returns all demo users (customers have an `account` section, staff do not)
 */
export async function loadDemoUsers(path: string): Promise<DemoUser[]> {
  const raw = JSON.parse(await readFile(resolve(path), 'utf8')) as { users: unknown };
  return z.array(demoUserSchema).parse(raw.users);
}
