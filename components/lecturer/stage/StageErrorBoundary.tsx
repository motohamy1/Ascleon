"use client";

import React, { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertCircle, RotateCcw } from "lucide-react";

interface StageErrorBoundaryProps {
  children: ReactNode;
  onReset?: () => void;
}

interface StageErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class StageErrorBoundary extends Component<
  StageErrorBoundaryProps,
  StageErrorBoundaryState
> {
  state: StageErrorBoundaryState = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): StageErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || "Unexpected rendering error in AI Lecturer.",
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[StageErrorBoundary]", error, info.componentStack);
  }

  handleRecover = () => {
    this.setState({ hasError: false, message: "" });
    this.props.onReset?.();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        className="flex h-full w-full flex-col items-center justify-center gap-4 bg-[var(--study-canvas-bg)] p-6 text-center text-[var(--study-text)]"
      >
        <div className="flex size-12 items-center justify-center rounded-2xl border border-rose-500/40 bg-rose-500/10 text-rose-500">
          <AlertCircle className="size-6" />
        </div>
        <div className="max-w-md space-y-1.5">
          <h3 className="text-base font-bold">Something interrupted the lecture view</h3>
          <p className="text-xs leading-relaxed text-[var(--study-text-soft)]">
            {this.state.message}
          </p>
        </div>
        <button
          type="button"
          onClick={this.handleRecover}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[color:var(--orange)] px-4 py-2 text-xs font-bold text-[color:var(--ink)] hover:brightness-105"
        >
          <RotateCcw className="size-3.5" />
          <span>Reload Lecture View</span>
        </button>
      </div>
    );
  }
}
