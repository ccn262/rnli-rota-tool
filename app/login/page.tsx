import Link from "next/link";
import { sendMagicLink, signInAsCrew } from "@/app/actions";
import { getActiveCrewSession, getAuthCrewMemberships } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

function unwrapJoin<T>(value: T | T[] | null | undefined) {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams?: Promise<{ sent?: string; email?: string; error?: string }>;
}) {
  const supabase = await createClient();
  const session = await getActiveCrewSession();
  const params = (await searchParams) || {};
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const [authMemberships, membershipsResult] = await Promise.all([
    getAuthCrewMemberships(),
    supabase
      .from("rota_memberships")
      .select(`
        id,
        role,
        rota_groups:rota_group_id ( name ),
        people:person_id ( first_name, last_name, email, mobile )
      `)
      .order("created_at", { ascending: true }),
  ]);

  const memberships = membershipsResult.data || [];

  return (
    <main className="min-h-[calc(100vh-73px)] bg-slate-100 text-slate-900">
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
          <section className="rounded-3xl bg-slate-950 p-6 text-white shadow-xl">
            <p className="text-sm uppercase tracking-[0.2em] text-orange-300">Crew access</p>
            <h1 className="mt-3 text-3xl font-bold">Mobile-friendly sign in</h1>
            <p className="mt-3 max-w-xl text-sm text-slate-300">
              Use an email magic link for phone-friendly login. If your email matches a crew record, the app can now link that sign-in to your crew profile for future access.
            </p>
            {session ? (
              <div className="mt-6 rounded-2xl border border-slate-800 bg-slate-900 p-4">
                <p className="text-sm text-slate-400">Current crew session</p>
                <p className="mt-1 text-lg font-semibold">{session.person?.first_name} {session.person?.last_name}</p>
                <p className="text-sm text-slate-300">{session.rotaGroup?.name || "Rota"} · {(session.role || "crew").toUpperCase()}</p>
              </div>
            ) : user ? (
              <div className="mt-6 rounded-2xl border border-slate-800 bg-slate-900 p-4">
                <p className="text-sm text-slate-400">Authenticated email</p>
                <p className="mt-1 text-lg font-semibold">{user.email}</p>
                <p className="text-sm text-slate-300">Choose the matching crew membership below if more than one rota uses this email. Once you continue, we will try to lock this sign-in to that crew profile.</p>
              </div>
            ) : null}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-xl font-semibold">Email magic link</h2>
            <p className="mt-2 text-sm text-slate-600">Best option for mobile devices. Enter the email saved on your crew record.</p>
            {params.sent === "1" ? (
              <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
                Magic link sent to {params.email || "your email"}. Open it on this phone to finish signing in.
              </div>
            ) : null}
            {params.error ? (
              <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
                {params.error}
              </div>
            ) : null}
            <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
              Supabase may temporarily rate-limit repeated sends. If you see a rate-limit message, wait a few minutes before trying again and check the newest email only, including spam/junk.
            </div>
            <form action={sendMagicLink} className="mt-4 space-y-3">
              <input
                name="email"
                type="email"
                defaultValue={params.email || user?.email || ""}
                placeholder="crew@example.org"
                required
                className="w-full rounded-xl border border-slate-300 px-3 py-3 text-sm"
              />
              <button className="w-full rounded-full bg-orange-500 px-4 py-3 text-sm font-semibold text-slate-950 hover:bg-orange-400">
                Send magic link
              </button>
            </form>
          </section>
        </div>

        {authMemberships.length > 0 ? (
          <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-xl font-semibold">Continue as crew</h2>
            <p className="mt-2 text-sm text-slate-600">These memberships match your authenticated email. Continuing will also try to save a permanent auth link for future sign-ins.</p>
            <div className="mt-4 space-y-3">
              {authMemberships.map((membership) => (
                <form key={membership.membershipId} action={signInAsCrew} className="rounded-2xl border border-slate-200 p-4">
                  <input type="hidden" name="membership_id" value={membership.membershipId} />
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-lg font-semibold text-slate-950">{membership.person?.first_name} {membership.person?.last_name}</p>
                      <p className="text-sm text-slate-600">{membership.rotaGroup?.name || "Rota"}</p>
                      <p className="mt-1 text-xs text-slate-500">{membership.person?.email || "No email"} · {membership.person?.mobile || "No mobile"}</p>
                    </div>
                    <span className={`rounded-full px-3 py-1 text-xs font-semibold ${String(membership.role || "crew").toLowerCase() === "admin" ? "bg-orange-100 text-orange-800" : "bg-slate-100 text-slate-700"}`}>
                      {membership.role || "crew"}
                    </span>
                  </div>
                  <button className="mt-4 rounded-full bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700">
                    Continue
                  </button>
                </form>
              ))}
            </div>
          </section>
        ) : null}

        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold">Quick crew switch</h2>
              <p className="mt-1 text-sm text-slate-600">Keep this fallback while we finish the full Supabase Auth rollout.</p>
            </div>
            <Link href="/" className="rounded-full border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700">
              Back to dashboard
            </Link>
          </div>
          <div className="mt-4 space-y-3">
            {memberships.map((membership) => {
              const person = unwrapJoin(membership.people);
              const rotaGroup = unwrapJoin(membership.rota_groups);
              if (!person) return null;
              return (
                <form key={membership.id} action={signInAsCrew} className="rounded-2xl border border-slate-200 p-4">
                  <input type="hidden" name="membership_id" value={membership.id} />
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-lg font-semibold text-slate-950">{person.first_name} {person.last_name}</p>
                      <p className="text-sm text-slate-600">{rotaGroup?.name || "Rota"}</p>
                      <p className="mt-1 text-xs text-slate-500">{person.email || "No email"} · {person.mobile || "No mobile"}</p>
                    </div>
                    <span className={`rounded-full px-3 py-1 text-xs font-semibold ${String(membership.role || "crew").toLowerCase() === "admin" ? "bg-orange-100 text-orange-800" : "bg-slate-100 text-slate-700"}`}>
                      {membership.role || "crew"}
                    </span>
                  </div>
                  <button className="mt-4 rounded-full bg-orange-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-orange-400">
                    Login as this crew member
                  </button>
                </form>
              );
            })}
          </div>
        </section>
      </div>
    </main>
  );
}


