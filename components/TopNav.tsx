import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getActiveCrewSession, isAdminRole } from "@/lib/session";
import { signOutCrew } from "@/app/actions";

export default async function TopNav() {
  const session = await getActiveCrewSession();
  const supabase = await createClient();

  const { count: openRequests } = await supabase
    .from("shift_requests")
    .select("id", { count: "exact", head: true })
    .eq("status", "open");

  const hasOpenRequests = (openRequests || 0) > 0;
  const nav = [
    { href: "/", label: "Dashboard", alert: hasOpenRequests },
    { href: "/calendar", label: "Calendar", badge: openRequests || 0, alert: hasOpenRequests },
    { href: "/my-shifts", label: "My Shifts" },    { href: "/crew", label: "Crew" },
    { href: "/profile", label: "Profile" },
    ...(session && isAdminRole(session.role) ? [{ href: "/admin", label: "Admin" }] : []),
  ];

  return (
    <header className="sticky top-0 z-50 border-b border-slate-800 bg-slate-950/95 text-white backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <Link href="/" className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-orange-500 font-bold text-slate-950">
            RNLI
          </div>
          <div>
            <p className="text-sm font-semibold">Night Cover Rota</p>
            <p className="text-xs text-slate-300">Crew dashboard</p>
          </div>
        </Link>

        <nav className="flex flex-wrap items-center gap-2">
          {nav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`rounded-full border px-3 py-2 text-sm transition ${item.alert ? "border-orange-400 bg-orange-500/15 text-orange-100 hover:bg-orange-500/25" : "border-slate-700 text-slate-100 hover:border-orange-400 hover:bg-slate-900"}`}
            >
              {item.label}
              {item.badge ? (
                <span className="ml-2 rounded-full bg-orange-500 px-2 py-0.5 text-xs font-semibold text-slate-950">
                  {item.badge}
                </span>
              ) : null}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          {session ? (
            <>
              <div className="rounded-2xl border border-slate-800 bg-slate-900 px-3 py-2 text-right">
                <p className="text-sm font-medium">
                  {session.person?.first_name} {session.person?.last_name}
                </p>
                <p className="text-xs text-slate-400">
                  {(session.role || "crew").toUpperCase()} · {session.rotaGroup?.name || "Rota"}
                </p>
              </div>
              <Link href="/login" className="rounded-full border border-slate-700 px-3 py-2 text-sm hover:border-orange-400">
                Switch
              </Link>
              <form action={signOutCrew}>
                <button className="rounded-full bg-orange-500 px-3 py-2 text-sm font-medium text-slate-950 hover:bg-orange-400">
                  Logout
                </button>
              </form>
            </>
          ) : (
            <Link href="/login" className="rounded-full bg-orange-500 px-4 py-2 text-sm font-medium text-slate-950 hover:bg-orange-400">
              Crew Login
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}

