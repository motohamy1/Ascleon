import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getLecturerAccess } from "@/lib/lecturer/feature-gate";

const { mockAuth, mockCurrentUser, mockIsSubscriptionAdmin } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockCurrentUser: vi.fn(),
  mockIsSubscriptionAdmin: vi.fn(),
}));

vi.mock("@clerk/nextjs/server", () => ({
  auth: mockAuth,
  currentUser: mockCurrentUser,
}));

vi.mock("@/lib/subscription.server", () => ({
  DEFAULT_OWNER_EMAILS: ["meltohamy080@gmail.com", "motohamy0000@gmail.com"],
  isSubscriptionAdmin: mockIsSubscriptionAdmin,
}));

describe("AI Lecturer feature gate", () => {
  const prevPublicFlag = process.env.LECTURER_PUBLIC_ENABLED;
  const prevAllowedEmails = process.env.LECTURER_ALLOWED_EMAILS;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.LECTURER_PUBLIC_ENABLED;
    delete process.env.LECTURER_ALLOWED_EMAILS;
    mockIsSubscriptionAdmin.mockResolvedValue({
      isAdmin: false,
      userId: null,
      email: null,
    });
  });

  afterEach(() => {
    if (prevPublicFlag === undefined) delete process.env.LECTURER_PUBLIC_ENABLED;
    else process.env.LECTURER_PUBLIC_ENABLED = prevPublicFlag;

    if (prevAllowedEmails === undefined) delete process.env.LECTURER_ALLOWED_EMAILS;
    else process.env.LECTURER_ALLOWED_EMAILS = prevAllowedEmails;
  });

  it("allows owner emails as admin-preview even when locked publicly", async () => {
    for (const ownerEmail of ["meltohamy080@gmail.com", "motohamy0000@gmail.com"]) {
      mockAuth.mockResolvedValue({ userId: "user_owner" });
      mockCurrentUser.mockResolvedValue({
        emailAddresses: [{ emailAddress: ownerEmail, verification: { status: "verified" } }],
      });

      const res = await getLecturerAccess();
      expect(res).toEqual({ allowed: true, mode: "admin-preview" });
    }
  });

  it("locks non-owner users when public flag is not enabled", async () => {
    mockAuth.mockResolvedValue({ userId: "user_student" });
    mockCurrentUser.mockResolvedValue({
      emailAddresses: [{ emailAddress: "student@example.com", verification: { status: "verified" } }],
    });

    const res = await getLecturerAccess();
    expect(res).toEqual({ allowed: false, mode: "locked" });
  });

  it("locks unauthenticated users", async () => {
    mockAuth.mockResolvedValue({ userId: null });

    const res = await getLecturerAccess();
    expect(res).toEqual({ allowed: false, mode: "locked" });
  });

  it("allows public access only when LECTURER_PUBLIC_ENABLED=true", async () => {
    process.env.LECTURER_PUBLIC_ENABLED = "true";
    mockAuth.mockResolvedValue({ userId: null });

    const res = await getLecturerAccess();
    expect(res).toEqual({ allowed: true, mode: "public" });
  });
});
