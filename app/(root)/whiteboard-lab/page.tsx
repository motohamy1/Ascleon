import { Metadata } from "next";
import Link from "next/link";
import { BookOpen, Lock, LogIn } from "lucide-react";
import { AscleonLogo } from "@/components/ui/AscleonLogo";
import { WhiteboardLabShowcase } from "@/components/board/WhiteboardLabShowcase";
import { getWhiteboardAccess } from "@/lib/whiteboard/feature-gate";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Interactive 2D + 3D Whiteboard Lab",
  description:
    "Explore Ascleon's interactive 2D handwritten whiteboard synchronized with real 3D human organs, periodic elements, molecules, proteins, and hinged geometry nets.",
};

export default async function WhiteboardLabPage() {
  const access = await getWhiteboardAccess();

  if (!access.allowed) {
    return (
      <main className="mx-auto w-full max-w-[1840px] 2xl:max-w-[2160px] min-h-[calc(100vh-120px)] px-3.5 pt-[94px] pb-16 sm:px-6 md:px-8 lg:px-10 xl:px-12 sm:pt-[102px] acid-bg transition-all">
        <div className="rounded-[24px] sm:rounded-[32px] bg-[color:var(--ink)] p-2.5 sm:p-4 shadow-frame">
          <section className="relative overflow-hidden rounded-[24px] bg-[color:var(--cream)] p-8 sm:p-12 lg:p-14 min-h-[370px] sm:min-h-[420px] flex flex-col justify-between shadow-chip">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <AscleonLogo size={42} className="shadow-xs" />
                <div>
                  <p className="meta-label text-[color:var(--ink)]/70">
                    Ascleon® · Living Board Studio
                  </p>
                  <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-[color:var(--ink)]/50">
                    2D + 3D Whiteboard Showcase
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 rounded-full border-2 border-[color:var(--ink)] bg-[color:var(--orange)] px-4 py-2 text-xs font-black uppercase tracking-wider text-[color:var(--ink)] shadow-chip">
                <Lock className="size-4 stroke-[2.5]" />
                <span>Locked • Coming Soon</span>
              </div>
            </div>

            <div className="my-auto py-8 max-w-2xl">
              <h1 className="display text-[clamp(2.4rem,5.5vw,4.5rem)] leading-[0.95] text-[color:var(--ink)]">
                Ascleon Living Board &amp; 3D Lab
              </h1>
              <p className="mt-5 text-[15px] sm:text-base leading-relaxed text-[color:var(--ink-soft)] max-w-xl">
                The interactive 2D handwritten whiteboard and 3D lab studio is currently locked while we finalize it. Return to your library or sign in with an authorized admin account to preview.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link
                  href="/library"
                  className="flex items-center gap-2.5 rounded-full border-2 border-[color:var(--ink)] bg-[color:var(--ink)] px-7 py-3.5 text-xs font-bold uppercase tracking-[0.08em] text-[color:var(--cream)] shadow-chip transition-all hover:bg-[#232029] active:scale-[0.98]"
                >
                  <BookOpen className="size-4 text-[color:var(--orange)]" />
                  <span>Return to Library</span>
                </Link>

                <Link
                  href="/sign-in"
                  className="flex items-center gap-2 rounded-full border-2 border-[color:var(--ink)] bg-[color:var(--orange)] px-7 py-3.5 text-xs font-bold uppercase tracking-[0.08em] text-[color:var(--ink)] shadow-chip transition-all hover:brightness-105 active:scale-[0.98]"
                >
                  <LogIn className="size-4" />
                  <span>Admin Sign In</span>
                </Link>
              </div>
            </div>
          </section>
        </div>
      </main>
    );
  }

  return <WhiteboardLabShowcase isAdminPreview={access.mode === "admin-preview"} />;
}
