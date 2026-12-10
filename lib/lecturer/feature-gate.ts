import { auth, currentUser } from "@clerk/nextjs/server";
import { DEFAULT_OWNER_EMAILS, isSubscriptionAdmin } from "@/lib/subscription.server";

export type LecturerAccessMode = "public" | "admin-preview" | "locked";

export interface LecturerAccessResult {
  allowed: boolean;
  mode: LecturerAccessMode;
}

function getLecturerPreviewEmailAllowlist(): Set<string> {
  const envEmails = (process.env.LECTURER_ALLOWED_EMAILS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  return new Set([
    ...DEFAULT_OWNER_EMAILS.map((e) => e.trim().toLowerCase()),
    ...envEmails,
  ]);
}

export async function getLecturerAccess(): Promise<LecturerAccessResult> {
  if (process.env.LECTURER_PUBLIC_ENABLED === "true") {
    return { allowed: true, mode: "public" };
  }

  try {
    const { userId } = await auth();
    if (userId) {
      const user = await currentUser();
      const allowlist = getLecturerPreviewEmailAllowlist();
      const verifiedEmails =
        user?.emailAddresses
          ?.filter((e) => !e.verification || e.verification.status === "verified")
          .map((e) => e.emailAddress.trim().toLowerCase()) ?? [];

      if (verifiedEmails.some((email) => allowlist.has(email))) {
        return { allowed: true, mode: "admin-preview" };
      }
    }

    const admin = await isSubscriptionAdmin();
    if (admin.isAdmin) {
      return { allowed: true, mode: "admin-preview" };
    }
  } catch {
    return { allowed: false, mode: "locked" };
  }

  return { allowed: false, mode: "locked" };
}
