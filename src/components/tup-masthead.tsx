import Image from "next/image";
import Link from "next/link";
import logo from "@/assets/LOGO_TUP.png";

export function TupMasthead() {
  return (
    <header className="tup-masthead">
      <a className="tup-skip focus-ring" href="#main-content">
        Ir al contenido
      </a>
      <div className="tup-masthead-inner">
        <Link href="/" className="tup-wordmark focus-ring">
          <Image src={logo} alt="Tecnológico Universitario Playacar" sizes="(max-width: 639px) 142px, 174px" />
        </Link>
        <span className="tup-masthead-label">Coordinación académica</span>
      </div>
    </header>
  );
}
