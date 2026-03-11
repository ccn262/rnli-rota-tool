import { redirect } from "next/navigation";
import { getActiveCrewSession, isAdminRole } from "@/lib/session";

export default async function RotasPage() {
  const session = await getActiveCrewSession();

  if (session && isAdminRole(session.role)) {
    redirect("/admin#rota-management");
  }

  redirect("/calendar#calendar-tools");
}
