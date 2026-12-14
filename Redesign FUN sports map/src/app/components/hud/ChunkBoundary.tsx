import { Component, type ReactNode } from "react";

/**
 * Keeps a lazily loaded part of a screen from taking the screen down with it. A failed download
 * lands here instead of at the route's error boundary, so the map, feed or shop stays usable.
 * Give it a new `key` to try again.
 */
export class ChunkBoundary extends Component<
  { onError?: (error: unknown) => void; fallback?: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    this.props.onError?.(error);
  }

  render() {
    return this.state.failed ? (this.props.fallback ?? null) : this.props.children;
  }
}
