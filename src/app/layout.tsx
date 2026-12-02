import type { Metadata } from "next";
import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { ThemeToggle } from "@/components/theme-toggle";
import { TupMasthead } from "@/components/tup-masthead";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sistema de Asignación de Clases",
  description: "Planeación académica y asignación de horarios sobre Firebase y Cloud Firestore."
};

const themeCookie = "tup_theme";

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  const dark = (await cookies()).get(themeCookie)?.value === "dark";
  return (
    <html lang="es" className={dark ? "dark" : undefined}>
      <body className="min-h-screen text-foreground antialiased">
        <TupMasthead themeToggle={<ThemeToggle initialDark={dark} cookieName={themeCookie} />} />
        {children}
      </body>
    </html>
  );
}
