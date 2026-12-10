"use client";

import { Moon, Sun } from "lucide-react";
import { useState } from "react";

export function ThemeToggle({ initialDark, cookieName }: { initialDark: boolean; cookieName: string }) {
  const [dark, setDark] = useState(initialDark);
  const Icon = dark ? Sun : Moon;

  function toggle() {
    const next = !dark;
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${cookieName}=${next ? "dark" : "light"}; Path=/; SameSite=Lax; Max-Age=31536000${secure}`;
    document.documentElement.classList.toggle("dark", next);
    setDark(next);
  }

  return (
    <button
      type="button"
      aria-label="Modo oscuro"
      aria-pressed={dark}
      title={dark ? "Activar modo claro" : "Activar modo oscuro"}
      onClick={toggle}
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-subtle transition-colors hover:bg-[#e8edf5] hover:text-[#1e3a5f] aria-pressed:border-slate-600 aria-pressed:bg-slate-900 aria-pressed:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a5f] focus-visible:ring-offset-2 dark:border-line dark:bg-card dark:text-slate-200 dark:focus-visible:ring-sky-400"
    >
      <Icon aria-hidden="true" className="size-5" />
    </button>
  );
}
