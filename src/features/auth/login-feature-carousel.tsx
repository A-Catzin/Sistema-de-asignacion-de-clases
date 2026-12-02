"use client";

import { CalendarDays, Layers, Pause, Play, Users } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";

const slides = [
  { title: "Planifica grupos", detail: "Organiza materias y asignaciones por grupo.", icon: Layers },
  { title: "Revisa la carga docente", detail: "Consulta las horas asignadas por docente.", icon: Users },
  { title: "Consulta los horarios", detail: "Revisa el cuadro de clases por grupo y día.", icon: CalendarDays }
] as const;

const slideDurationMs = 6000;
const reducedMotionQuery = "(prefers-reduced-motion: reduce)";

function subscribeToMotionPreference(notify: () => void) {
  const preference = window.matchMedia(reducedMotionQuery);
  preference.addEventListener("change", notify);
  return () => preference.removeEventListener("change", notify);
}

function prefersReducedMotion() {
  return window.matchMedia(reducedMotionQuery).matches;
}

export function LoginFeatureCarousel() {
  const [active, setActive] = useState(0);
  const [playback, setPlayback] = useState<boolean | null>(null);
  const reducedMotion = useSyncExternalStore(subscribeToMotionPreference, prefersReducedMotion, () => false);
  const playing = playback ?? !reducedMotion;
  const playbackLabel = playing ? "Pausar carrusel" : "Reanudar carrusel";
  const PlaybackIcon = playing ? Pause : Play;

  useEffect(() => {
    if (!playing) return;
    const interval = window.setInterval(() => setActive((current) => (current + 1) % slides.length), slideDurationMs);
    return () => window.clearInterval(interval);
  }, [playing]);

  return (
    <section aria-label="Funciones del sistema" aria-roledescription="carrusel" className="relative mt-6 max-w-md border-t border-white/30 pt-4 sm:mt-8">
      <div role="status" aria-live={playing ? "off" : "polite"} aria-atomic="true" className="grid">
        {slides.map(({ title, detail, icon: Icon }, index) => (
          <div
            key={title}
            aria-hidden={index !== active}
            className={`col-start-1 row-start-1 flex items-start gap-3 ${index === active ? "" : "invisible"}`}
          >
            <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-[var(--institutional-gold)]" />
            <div>
              <span className="sr-only">{index + 1} de {slides.length}. </span>
              <h2 className="font-semibold leading-5">{title}</h2>
              <div className="mt-1 text-sm leading-5 text-slate-100">{detail}</div>
            </div>
          </div>
        ))}
      </div>
      <button
        type="button"
        aria-label={playbackLabel}
        onClick={() => setPlayback(!playing)}
        className="sr-only focus:not-sr-only focus:absolute focus:right-0 focus:top-full focus:mt-1 focus:inline-flex focus:h-6 focus:w-8 focus:items-center focus:justify-center focus:rounded focus:text-white focus:outline focus:outline-2 focus:outline-white"
      >
        <PlaybackIcon aria-hidden="true" className="size-4" />
      </button>
    </section>
  );
}
