'use client';

import React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ClerkLoaded, ClerkLoading, SignIn, SignUp } from '@clerk/nextjs';
import { BookOpen, Mic, Sparkles } from 'lucide-react';
import { AscleonLogo } from '@/components/ui/AscleonLogo';
import { cn } from '@/lib/utils';

interface AuthPortalProps {
  mode: 'sign-in' | 'sign-up';
}

const featureHighlights = [
  {
    icon: Mic,
    title: 'Live Bilingual Voice Mentor',
    desc: 'Talk through concepts in English, Egyptian Arabic, or Mix—grounded in your PDF.',
    badgeBg: 'bg-[#7fd8c9]',
    stagger: 'auth-stagger-1',
  },
  {
    icon: Sparkles,
    title: 'Interactive Simulators & Maps',
    desc: 'Morph dense chapters into visual roadmaps, tables, and live 3D physiology labs.',
    badgeBg: 'bg-[color:var(--orange)]',
    stagger: 'auth-stagger-2',
  },
  {
    icon: BookOpen,
    title: 'Case-Based Medical QBanks',
    desc: 'Drill high-yield clinical vignettes, mnemonics, and exam-ready mastery tracking.',
    badgeBg: 'bg-[color:var(--panel)]',
    stagger: 'auth-stagger-3',
  },
];

const clerkAppearance = {
  variables: {
    colorPrimary: '#0f0e10',
    colorText: '#0f0e10',
    colorTextSecondary: '#3d485e',
    colorBackground: 'transparent',
    colorInputBackground: '#ffffff',
    colorInputText: '#0f0e10',
    borderRadius: '0.85rem',
    fontFamily: 'var(--font-mona-sans), system-ui, sans-serif',
  },
  elements: {
    rootBox: 'w-full',
    cardBox: 'w-full shadow-none border-none bg-transparent',
    card: 'w-full shadow-none border-none bg-transparent p-0 gap-4',
    headerTitle:
      'font-serif text-2xl sm:text-[26px] font-bold tracking-tight text-[color:var(--ink)]',
    headerSubtitle: 'text-sm text-[color:var(--ink)]/70',
    socialButtonsBlockButtonText: 'font-semibold text-[color:var(--ink)] text-sm',
    dividerLine: 'bg-[color:var(--ink)]/15',
    dividerText: 'text-xs font-bold uppercase tracking-wider text-[color:var(--ink)]/50',
    formFieldLabel: 'text-xs font-bold uppercase tracking-wider text-[color:var(--ink)]/80',
    footer: 'bg-transparent pt-2',
    footerActionText: 'text-sm text-[color:var(--ink)]/70',
    footerActionLink:
      'text-sm font-bold text-[color:var(--ink)] underline underline-offset-4 hover:text-[color:var(--orange)] transition-colors',
    identityPreview:
      'border-2 border-[color:var(--ink)]/15 bg-white rounded-xl shadow-none',
    formResendCodeLink: 'font-bold text-[color:var(--orange)]',
  },
};

export function AuthPortal({ mode }: AuthPortalProps) {
  const searchParams = useSearchParams();
  const redirectUrl = searchParams.get('redirect_url');
  const safeQuery = redirectUrl
    ? `?redirect_url=${encodeURIComponent(redirectUrl)}`
    : '';

  const signInHref = `/sign-in${safeQuery}`;
  const signUpHref = `/sign-up${safeQuery}`;

  return (
    <main className="acid-bg min-h-screen w-full flex items-center justify-center p-3 sm:p-5 lg:p-8">
      <div className="w-full max-w-[1160px] rounded-[24px] sm:rounded-[32px] bg-[color:var(--ink)] p-2.5 sm:p-3.5 shadow-frame auth-enter">
        <div className="grid gap-3 md:grid-cols-12">
          {/* Left Brand & Feature Showcase */}
          <section className="hidden md:flex md:col-span-6 relative overflow-hidden rounded-[22px] bg-[color:var(--cream)] p-6 lg:p-8 xl:p-10 flex-col justify-between min-h-[620px]">
            {/* Top Brand Row */}
            <div className="relative z-10 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <AscleonLogo
                  size={38}
                  className="shadow-xs transition-transform duration-300 hover:scale-105"
                />
                <span className="meta-label text-[color:var(--ink)]/80">
                  Ascleon® · Medical Study Companion
                </span>
              </div>
              <div className="barcode h-7 w-20 shrink-0 text-[color:var(--ink)]" />
            </div>

            {/* Center Editorial Hero & Staggered Cards */}
            <div className="relative z-10 my-auto py-6">
              <h1 className="display text-[clamp(2.9rem,4.4vw,4.3rem)] leading-[0.94] text-[color:var(--ink)]">
                Study smarter.
                <br />
                Never alone.
              </h1>
              <p className="mt-4 max-w-md text-[15px] leading-relaxed text-[color:var(--ink-soft)]">
                Sign in to unlock live bilingual voice tutoring, visual
                physiology simulators, and exam-ready medical QBanks.
              </p>

              <div className="mt-6 flex flex-col gap-3">
                {featureHighlights.map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.title}
                      className={cn(
                        'flex items-start gap-3.5 rounded-[16px] border-2 border-[color:var(--ink)] bg-[color:var(--panel)]/90 p-3.5 shadow-chip transition-transform duration-200 hover:-translate-y-0.5',
                        item.stagger
                      )}
                    >
                      <div
                        className={cn(
                          'flex size-10 shrink-0 items-center justify-center rounded-xl border-2 border-[color:var(--ink)] text-[color:var(--ink)]',
                          item.badgeBg
                        )}
                      >
                        <Icon className="size-4.5 stroke-[2.25]" />
                      </div>
                      <div className="min-w-0">
                        <h2 className="font-serif text-sm font-bold text-[color:var(--ink)]">
                          {item.title}
                        </h2>
                        <p className="mt-0.5 text-xs leading-relaxed text-[color:var(--ink)]/75">
                          {item.desc}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Bottom Status Pill */}
            <div className="relative z-10 flex items-center justify-between gap-4">
              <div className="inline-flex items-center gap-2.5 rounded-full border-2 border-[color:var(--ink)] bg-[color:var(--panel)] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[color:var(--ink)] shadow-chip">
                <span className="relative flex size-2.5">
                  <span className="auth-pulse-ring absolute inset-0 rounded-full bg-[#43a08f]" />
                  <span className="relative inline-flex size-2.5 rounded-full bg-[#43a08f]" />
                </span>
                <span>Free to start · Instant access</span>
              </div>
            </div>

            {/* Floating Chrome Spheres */}
            <div className="pointer-events-none absolute -bottom-8 -right-6 flex items-end gap-2.5 opacity-95">
              <div className="auth-float-delayed chrome-sphere-violet mb-10 size-12 shrink-0" />
              <div className="auth-float chrome-sphere size-28 shrink-0" />
            </div>
          </section>

          {/* Right Auth Form Panel */}
          <section className="md:col-span-6 rounded-[22px] bg-[color:var(--panel)] p-5 sm:p-8 xl:p-10 flex flex-col justify-center">
            {/* Mobile Compact Brand Header */}
            <div className="flex md:hidden items-center justify-between gap-3 mb-5 pb-4 border-b border-[color:var(--ink)]/10">
              <div className="flex items-center gap-2.5">
                <AscleonLogo size={32} />
                <span className="font-serif text-lg font-bold tracking-tight text-[color:var(--ink)]">
                  Ascleon
                </span>
              </div>
              <span className="rounded-full border border-[color:var(--ink)] bg-[color:var(--cream)] px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[color:var(--ink)]">
                Medical Study AI
              </span>
            </div>

            {/* Smooth Animated Mode Switcher */}
            <div
              role="tablist"
              aria-label="Authentication mode"
              className="relative grid grid-cols-2 w-full max-w-[320px] mx-auto rounded-full border-2 border-[color:var(--ink)] bg-[color:var(--paper)] p-1 mb-6"
            >
              <span
                aria-hidden="true"
                className={cn(
                  'pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-[color:var(--ink)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
                  mode === 'sign-up' ? 'translate-x-full' : 'translate-x-0'
                )}
              />
              <Link
                href={signInHref}
                role="tab"
                aria-selected={mode === 'sign-in'}
                className={cn(
                  'relative z-10 rounded-full py-2.5 text-center text-xs sm:text-sm font-bold uppercase tracking-wider transition-colors duration-200',
                  mode === 'sign-in'
                    ? 'text-[color:var(--cream)]'
                    : 'text-[color:var(--ink)]/75 hover:text-[color:var(--ink)]'
                )}
              >
                Sign in
              </Link>
              <Link
                href={signUpHref}
                role="tab"
                aria-selected={mode === 'sign-up'}
                className={cn(
                  'relative z-10 rounded-full py-2.5 text-center text-xs sm:text-sm font-bold uppercase tracking-wider transition-colors duration-200',
                  mode === 'sign-up'
                    ? 'text-[color:var(--cream)]'
                    : 'text-[color:var(--ink)]/75 hover:text-[color:var(--ink)]'
                )}
              >
                Create account
              </Link>
            </div>

            {/* Clerk Auth Surface */}
            <div className="auth-portal-clerk w-full">
              <ClerkLoading>
                <div className="space-y-4 py-2 animate-pulse">
                  <div className="space-y-2">
                    <div className="h-7 w-44 rounded-lg bg-[color:var(--ink)]/10" />
                    <div className="h-4 w-64 rounded-lg bg-[color:var(--ink)]/10" />
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 pt-1">
                    <div className="h-11 w-full rounded-xl bg-[color:var(--ink)]/10" />
                  </div>
                  <div className="h-3 w-full rounded bg-[color:var(--ink)]/10" />
                  <div className="space-y-3 pt-1">
                    <div className="h-11 w-full rounded-xl bg-[color:var(--ink)]/10" />
                    <div className="h-11 w-full rounded-xl bg-[color:var(--ink)]/10" />
                  </div>
                  <div className="h-11 w-full rounded-xl bg-[color:var(--ink)]/20" />
                </div>
              </ClerkLoading>

              <ClerkLoaded>
                <div key={mode} className="auth-enter">
                  {mode === 'sign-in' ? (
                    <SignIn
                      routing="path"
                      path="/sign-in"
                      signUpUrl="/sign-up"
                      fallbackRedirectUrl="/"
                      appearance={clerkAppearance}
                    />
                  ) : (
                    <SignUp
                      routing="path"
                      path="/sign-up"
                      signInUrl="/sign-in"
                      fallbackRedirectUrl="/"
                      appearance={clerkAppearance}
                    />
                  )}
                </div>
              </ClerkLoaded>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}

export default AuthPortal;
