import { createAuth } from "@repo/auth";
import { authMembers, authOrganizations, authSessions } from "@repo/auth/schema";
import { createDb } from "@repo/db";
import { eq } from "drizzle-orm";
import { env } from "../env";

async function main() {
  if (!(env.DATABASE_URL && env.BETTER_AUTH_SECRET)) {
    throw new Error("DATABASE_URL and BETTER_AUTH_SECRET are required");
  }

  if (!(env.AUTH_SEED_EMAIL && env.AUTH_SEED_PASSWORD)) {
    throw new Error("AUTH_SEED_EMAIL and AUTH_SEED_PASSWORD are required");
  }

  const db = createDb(env.DATABASE_URL);
  const auth = createAuth({
    db,
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL ?? `http://localhost:${env.PORT}`,
    trustedOrigins: [env.WEB_APP_URL ?? "http://localhost:3000"],
    allowSignUp: true,
  });

  let userId: string | null = null;

  try {
    const signIn = await auth.api.signInEmail({
      body: {
        email: env.AUTH_SEED_EMAIL,
        password: env.AUTH_SEED_PASSWORD,
      },
    });
    userId = signIn.user.id;
    console.info("Admin user already exists");
  } catch {
    const signUp = await auth.api.signUpEmail({
      body: {
        email: env.AUTH_SEED_EMAIL,
        password: env.AUTH_SEED_PASSWORD,
        name: "Admin",
      },
    });
    userId = signUp.user.id;
    console.info(`Seeded admin user ${env.AUTH_SEED_EMAIL}`);
  }

  if (!userId) {
    throw new Error("Failed to resolve seeded user id");
  }

  const organizationId = env.DEFAULT_ORGANIZATION_ID;
  await db
    .insert(authOrganizations)
    .values({
      id: organizationId,
      name: "Default",
      slug: organizationId,
    })
    .onConflictDoNothing();

  await db
    .insert(authMembers)
    .values({
      id: `member_seed_${userId}`,
      organizationId,
      userId,
      role: "owner",
    })
    .onConflictDoNothing();

  await db
    .update(authSessions)
    .set({ activeOrganizationId: organizationId })
    .where(eq(authSessions.userId, userId));

  console.info(`Ensured organization membership for ${env.AUTH_SEED_EMAIL}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
