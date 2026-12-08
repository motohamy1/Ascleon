import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthPortal } from "@/components/auth/AuthPortal";

export const metadata: Metadata = {
  title: "Sign In",
  description:
    "Sign in to Ascleon to start studying with your AI medical companion.",
};

export default function SignInPage() {
  return (
    <Suspense fallback={null}>
      <AuthPortal mode="sign-in" />
    </Suspense>
  );
}
