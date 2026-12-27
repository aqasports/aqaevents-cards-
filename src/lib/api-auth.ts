import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "./auth-options";
import { prisma } from "./prisma";
import { logger } from "@/lib/logger";
import { passwordStamp } from "@/lib/password-stamp";

export async function requireAdminSession() {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      logger.warn("[api-auth] No session or user id found. NEXTAUTH_URL:", process.env.NEXTAUTH_URL ?? "(not set)");
      return { session: null, error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
    }

    // Verify that the user still exists in the database and sync live role.
    // This catches stale sessions from database resets or role demotions.
    let userExists: { id: string; role?: string; passwordHash?: string } | null = null;
    try {
      userExists = await prisma.adminUser.findUnique({
        where: { id: session.user.id },
        select: { id: true, role: true, passwordHash: true },
      });
    } catch (dbErr) {
      logger.error("[api-auth] Database error verifying user:", dbErr);
      return {
        session: null,
        error: NextResponse.json(
          { error: "Database connection error. Please try again." },
          { status: 503 }
        ),
      };
    }

    if (!userExists) {
      return {
        session: null,
        error: NextResponse.json(
          { error: "Stale session. If you recently reset the database, please log out of the admin panel and log back in." },
          { status: 401 }
        ),
      };
    }

    // A session with no stamp predates this check and would otherwise renew itself for ever.
    if (userExists.passwordHash && session.user.pwv !== passwordStamp(userExists.passwordHash)) {
      return {
        session: null,
        error: NextResponse.json({ error: "Your password was changed. Please sign in again." }, { status: 401 }),
      };
    }

    if (userExists.role) {
      session.user.role = userExists.role;
    }

    return { session, error: null };
  } catch (err) {
    logger.error("[api-auth] Unexpected error in requireAdminSession:", err);
    return {
      session: null,
      error: NextResponse.json(
        { error: "Authentication service error. Please try again." },
        { status: 500 }
      ),
    };
  }
}

export async function requireSuperAdminSession() {
  const { session, error } = await requireAdminSession();
  if (error || !session) return { session: null, error };

  if (session.user.role !== "super_admin") {
    return {
      session: null,
      error: NextResponse.json({ error: "Forbidden: Super Admin role required" }, { status: 403 }),
    };
  }

  return { session, error: null };
}

export async function requireOrgSession(allowedRoles?: string[]) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id || !session?.user?.organizationId) {
      return {
        session: null,
        organizationId: null,
        role: null,
        error: NextResponse.json({ error: "Unauthorized: Corporate Portal session required" }, { status: 401 }),
      };
    }

    const orgUser = await prisma.organizationUser.findUnique({
      where: { id: session.user.id },
      select: { id: true, organizationId: true, role: true, active: true },
    });

    if (!orgUser || !orgUser.active) {
      return {
        session: null,
        organizationId: null,
        role: null,
        error: NextResponse.json({ error: "Unauthorized: Organization user inactive or not found" }, { status: 401 }),
      };
    }

    if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(orgUser.role)) {
      return {
        session: null,
        organizationId: orgUser.organizationId,
        role: orgUser.role,
        error: NextResponse.json({ error: "Forbidden: Insufficient portal role permissions" }, { status: 403 }),
      };
    }

    return {
      session,
      organizationId: orgUser.organizationId,
      role: orgUser.role,
      user: orgUser,
      error: null,
    };
  } catch (err) {
    logger.error("[api-auth] Error in requireOrgSession:", err);
    return {
      session: null,
      organizationId: null,
      role: null,
      error: NextResponse.json({ error: "Authentication service error" }, { status: 500 }),
    };
  }
}
