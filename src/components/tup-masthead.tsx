import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import logo from "@/assets/LOGO_TUP.png";
import whiteLogo from "@/assets/LOGO_TUP_BLANCO.webp";

const logoSizes = "(max-width: 639px) 142px, 174px";

export function TupMasthead({ themeToggle }: { themeToggle: ReactNode }) {
  return (
    <header className="tup-masthead">
      <a className="tup-skip focus-ring" href="#main-content">
        Ir al contenido
      </a>
      <div className="tup-masthead-inner">
        <Link href="/" className="tup-wordmark focus-ring">
          <Image src={logo} alt="Tecnológico Universitario Playacar" sizes={logoSizes} className="dark:hidden" />
          <Image src={whiteLogo} alt="Tecnológico Universitario Playacar" sizes={logoSizes} className="tup-wordmark-dark hidden dark:block" />
        </Link>
        <span className="tup-masthead-label hidden min-[360px]:block">Coordinación académica</span>
        {themeToggle}
      </div>
    </header>
  );
}
