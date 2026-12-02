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
      className="ml-auto inline-flex size-10 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-100 aria-pressed:border-slate-500 aria-pressed:bg-slate-900 aria-pressed:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1e3a5f] dark:focus-visible:outline-sky-400"
    >
      <Icon aria-hidden="true" className="size-5" />
    </button>
  );
}
