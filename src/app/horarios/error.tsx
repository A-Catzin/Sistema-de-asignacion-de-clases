"use client";

import { Button } from "@/components/ui/button";

export default function ScheduleError({ reset }: { reset: () => void }) {
  return (
    <section className="mx-auto max-w-6xl space-y-3 px-4 py-8">
      <h1 className="text-xl font-semibold text-ink">No se pudieron cargar los horarios</h1>
      <p role="alert" className="text-sm text-muted-foreground">
        Intenta de nuevo. No se modificó ningún horario.
      </p>
      <Button onClick={reset}>Volver a intentar</Button>
    </section>
  );
}
