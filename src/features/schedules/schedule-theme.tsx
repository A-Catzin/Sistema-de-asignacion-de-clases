"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

export function ScheduleTheme({ initialDark, children }: { initialDark: boolean; children: ReactNode }) {
  const [dark, setDark] = useState(initialDark);
  function toggle() {
    const next = !dark;
    document.cookie = `schedule_theme=${next ? "dark" : "light"}; Path=/horarios; SameSite=Lax; Max-Age=31536000`;
    setDark(next);
  }
  return (
    <div className={`schedule-theme min-h-screen bg-background text-foreground${dark ? " dark" : ""}`}>
      <main className="mx-auto grid w-full max-w-6xl content-start gap-5 px-4 py-8 sm:px-6">
        <div className="flex justify-end">
          <Button variant="secondary" aria-pressed={dark} onClick={toggle}>
            Modo oscuro
          </Button>
        </div>
        {children}
      </main>
    </div>
  );
}
