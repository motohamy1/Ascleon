import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthPortal } from "@/components/auth/AuthPortal";

export const metadata: Metadata = {
  title: "Create Account",
  description:
    "Create your free Ascleon account and unlock AI-powered medical study tools.",
};

export default function SignUpPage() {
  return (
    <Suspense fallback={null}>
      <AuthPortal mode="sign-up" />
    </Suspense>
  );
}
