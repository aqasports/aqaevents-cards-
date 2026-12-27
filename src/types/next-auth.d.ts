import "next-auth";
import "next-auth/jwt";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      email?: string | null;
      name?: string | null;
      role: string;
      organizationId?: string | null;
      userType?: "admin" | "org";
      pwv?: string;
    };
  }

  interface User {
    role?: string;
    organizationId?: string | null;
    userType?: "admin" | "org";
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id?: string;
    role?: string;
    organizationId?: string | null;
    userType?: "admin" | "org";
  }
}
