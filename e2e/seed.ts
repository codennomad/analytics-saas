import { createDbClient } from '@analytics/db';
import { organizations, users } from '@analytics/db/schema';
import { hash } from '@node-rs/argon2';
import { eq } from 'drizzle-orm';

/**
 * Seed script para testes E2E
 * 
 * Cria usuário de teste com credenciais conhecidas:
 * - Email: e2e@test.com
 * - Password: SecurePass123!@#
 * - Organization: E2E Test Org
 * 
 * Uso: pnpm test:e2e:seed
 */

const E2E_USER_EMAIL = process.env.E2E_USER_EMAIL || 'e2e@test.com';
const E2E_USER_PASSWORD = process.env.E2E_USER_PASSWORD || 'SecurePass123!@#';
const E2E_ORG_NAME = 'E2E Test Organization';

async function main() {
  const db = createDbClient(process.env.DATABASE_URL!);
  
  console.log('🌱 Seeding E2E test data...');

  try {
    // Check if user already exists
    const existingUser = await db.query.users.findFirst({
      where: eq(users.email, E2E_USER_EMAIL),
    });

    if (existingUser) {
      console.log(`✅ E2E user already exists: ${E2E_USER_EMAIL}`);
      console.log(`   Organization ID: ${existingUser.organizationId}`);
      return;
    }

    // Create organization
    const [org] = await db.insert(organizations).values({
      name: E2E_ORG_NAME,
      plan: 'free',
      eventsQuota: 10000,
      billingEmail: E2E_USER_EMAIL,
    }).returning();

    console.log(`✅ Created organization: ${org.name} (${org.id})`);

    // Hash password
    const passwordHash = await hash(E2E_USER_PASSWORD, {
      memoryCost: 19456,
      timeCost: 2,
      outputLen: 32,
      parallelism: 1,
    });

    // Create user
    const [user] = await db.insert(users).values({
      organizationId: org.id,
      email: E2E_USER_EMAIL,
      passwordHash,
      name: 'E2E Test User',
      role: 'owner',
    }).returning();

    console.log(`✅ Created user: ${user.email} (${user.id})`);
    console.log(`   Role: ${user.role}`);
    console.log('');
    console.log('🎉 E2E seed complete!');
    console.log('');
    console.log('Use these credentials for testing:');
    console.log(`   Email: ${E2E_USER_EMAIL}`);
    console.log(`   Password: ${E2E_USER_PASSWORD}`);

  } catch (error) {
    console.error('❌ Seed failed:', error);
    process.exit(1);
  }
}

main();
