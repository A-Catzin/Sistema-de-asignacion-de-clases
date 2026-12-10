import type { Metadata } from "next";
import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { AppShell, type ShellActor } from "@/components/app-shell";
import { getCurrentActorScope } from "@/lib/auth/server-scope";
import { getCurrentServerSession } from "@/lib/auth/server-session";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sistema de Asignación de Clases",
  description: "Planeación académica y asignación de horarios del Tecnológico Universitario Playacar."
};

const themeCookie = "tup_theme";

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  const dark = (await cookies()).get(themeCookie)?.value === "dark";
  let actor: ShellActor | null = null;
  try {
    const [session, scope] = await Promise.all([getCurrentServerSession(), getCurrentActorScope()]);
    if (session.ok && scope.ok) {
      actor = {
        displayName: session.user.displayName,
        email: session.user.email,
        role: scope.actor.role,
        blockedModules: scope.actor.blockedModules ?? []
      };
    }
  } catch {
    actor = null;
  }

  return (
    <html lang="es" className={dark ? "dark" : undefined}>
      <body className="min-h-screen text-foreground antialiased">
        <AppShell actor={actor} initialDark={dark} cookieName={themeCookie}>
          {children}
        </AppShell>
      </body>
    </html>
  );
}
