import { redirect } from "next/navigation";
import { getCurrentServerSession } from "@/lib/auth/server-session";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const session = await getCurrentServerSession();
  redirect(session.ok ? "/dashboard" : "/login");
}
