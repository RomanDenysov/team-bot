import { createAuth } from "@repo/auth";
import { createDb } from "@repo/db";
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

  try {
    await auth.api.signInEmail({
      body: {
        email: env.AUTH_SEED_EMAIL,
        password: env.AUTH_SEED_PASSWORD,
      },
    });
    console.info("Admin user already exists");
    return;
  } catch {
    // fall through to sign-up
  }

  await auth.api.signUpEmail({
    body: {
      email: env.AUTH_SEED_EMAIL,
      password: env.AUTH_SEED_PASSWORD,
      name: "Admin",
    },
  });

  console.info(`Seeded admin user ${env.AUTH_SEED_EMAIL}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
