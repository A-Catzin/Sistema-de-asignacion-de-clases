import type { ReactNode } from "react";

export function ScheduleTheme({ children }: { children: ReactNode }) {
  return (
    <div className="schedule-theme min-h-[calc(100svh-var(--masthead-height))] bg-[var(--canvas)] text-foreground">
      <main id="main-content" tabIndex={-1} className="app-workspace 2xl:!max-w-screen-2xl">{children}</main>
    </div>
  );
}
