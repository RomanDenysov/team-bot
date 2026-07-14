import type { Database } from "@repo/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { organization } from "better-auth/plugins";
import { eq } from "drizzle-orm";
import {
  authAccounts,
  authInvitations,
  authMembers,
  authOrganizations,
  authSessions,
  authUsers,
  authVerifications,
} from "./schema";

export interface CreateAuthOptions {
  allowSignUp: boolean;
  baseURL: string;
  db: Database;
  secret: string;
  trustedOrigins: string[];
}

function slugFromEmail(email: string): string {
  const local = email.split("@")[0] ?? "user";
  const slug = local
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug.length > 0 ? slug : "user";
}

function createOrganizationId(userId: string): string {
  return `org_${userId}`;
}

export function createAuth(options: CreateAuthOptions) {
  return betterAuth({
    baseURL: options.baseURL,
    secret: options.secret,
    trustedOrigins: options.trustedOrigins,
    database: drizzleAdapter(options.db, {
      provider: "pg",
      schema: {
        user: authUsers,
        session: authSessions,
        account: authAccounts,
        verification: authVerifications,
        organization: authOrganizations,
        member: authMembers,
        invitation: authInvitations,
      },
    }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: !options.allowSignUp,
    },
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            const organizationId = createOrganizationId(user.id);
            const slug = `${slugFromEmail(user.email)}-${user.id.slice(0, 8)}`;

            await options.db
              .insert(authOrganizations)
              .values({
                id: organizationId,
                name: "Personal",
                slug,
              })
              .onConflictDoNothing();

            await options.db
              .insert(authMembers)
              .values({
                id: `member_${user.id}`,
                organizationId,
                userId: user.id,
                role: "owner",
              })
              .onConflictDoNothing();
          },
        },
      },
      session: {
        create: {
          after: async (session) => {
            const memberships = await options.db
              .select({ organizationId: authMembers.organizationId })
              .from(authMembers)
              .where(eq(authMembers.userId, session.userId));

            if (memberships.length !== 1) {
              return;
            }

            const organizationId = memberships[0]!.organizationId;
            await options.db
              .update(authSessions)
              .set({ activeOrganizationId: organizationId })
              .where(eq(authSessions.id, session.id));
          },
        },
      },
    },
    plugins: [organization()],
  });
}

export type Auth = ReturnType<typeof createAuth>;
export type Session = Auth["$Infer"]["Session"];
