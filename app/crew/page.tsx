import Link from "next/link";
import { addCrewMember, deleteCrewMember, updateCrewMember } from "@/app/actions";
import ConfirmButton from "@/components/ConfirmButton";
import { getActiveCrewSession, isAdminRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export default async function CrewPage({
  searchParams,
}: {
  searchParams?: Promise<{ success?: string; error?: string }>;
}) {
  const session = await getActiveCrewSession();
  const supabase = await createClient();
  const params = (await searchParams) || {};
  const isAdmin = isAdminRole(session?.role);

  const [{ data: crew }, { data: rotaGroups }] = await Promise.all([
    supabase
      .from("rota_memberships")
      .select(`
        id,
        role,
        rota_group_id,
        person_id,
        people:person_id ( id, first_name, last_name, mobile, email, is_active ),
        rota_groups:rota_group_id ( id, name )
      `)
      .order("created_at", { ascending: true }),
    supabase.from("rota_groups").select("id, name").order("name", { ascending: true }),
  ]);

  return (
    <main className="min-h-[calc(100vh-73px)] bg-slate-100 text-slate-900">
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-3xl font-bold">Crew</h1>
            <p className="mt-2 text-slate-600">Visible crew list for all users, with admin management controls for membership roles and contacts.</p>
          </div>
          {session ? (
            <div className={`rounded-2xl px-4 py-3 text-sm ${isAdmin ? "border border-orange-200 bg-orange-50 text-orange-800" : "border border-slate-200 bg-white text-slate-700"}`}>
              Signed in as {isAdmin ? "admin" : "crew"}: {session.person?.first_name} {session.person?.last_name}
            </div>
          ) : (
            <Link href="/login" className="inline-flex rounded-full bg-orange-500 px-4 py-2 font-semibold text-slate-950">Open crew login</Link>
          )}
        </div>

        {params.success ? (
          <div className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">{params.success}</div>
        ) : null}
        {params.error ? (
          <div className="mt-6 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{params.error}</div>
        ) : null}

        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-sm text-slate-500">Crew records</p>
            <p className="mt-2 text-3xl font-bold text-slate-950">{crew?.length || 0}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-sm text-slate-500">Rota groups</p>
            <p className="mt-2 text-3xl font-bold text-slate-950">{rotaGroups?.length || 0}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-sm text-slate-500">Mode</p>
            <p className="mt-2 text-lg font-semibold text-slate-950">{isAdmin ? "Full management" : "Read only"}</p>
          </div>
        </div>

        {isAdmin ? (
          <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="text-xl font-semibold">Add crew member</h2>
                <p className="mt-1 text-sm text-slate-600">Use simple phone-friendly fields, then adjust profile details later if needed.</p>
              </div>
              <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">Admin only</span>
            </div>
            <form action={addCrewMember} className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              <input name="first_name" placeholder="First name" required className="min-h-11 rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              <input name="last_name" placeholder="Last name" required className="min-h-11 rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              <select name="rota_group_id" required defaultValue="" className="min-h-11 rounded-xl border border-slate-300 px-3 py-2 text-sm">
                <option value="">Select rota</option>
                {(rotaGroups || []).map((rota) => (
                  <option key={rota.id} value={rota.id}>{rota.name}</option>
                ))}
              </select>
              <select name="role" defaultValue="crew" className="min-h-11 rounded-xl border border-slate-300 px-3 py-2 text-sm">
                <option value="crew">Crew</option>
                <option value="admin">Admin</option>
              </select>
              <input name="mobile" placeholder="Mobile" className="min-h-11 rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              <input name="email" placeholder="Email" type="email" className="min-h-11 rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              <button className="rounded-full bg-slate-900 px-4 py-3 text-sm font-semibold text-white md:col-span-2 xl:col-span-3 xl:justify-self-start">Add crew member</button>
            </form>
          </section>
        ) : null}

        <section className="mt-6 space-y-4">
          {(crew || []).length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-500">No crew memberships found.</div>
          ) : (
            (crew || []).map((membership) => {
              const person = Array.isArray(membership.people) ? membership.people[0] : membership.people;
              const rotaGroup = Array.isArray(membership.rota_groups) ? membership.rota_groups[0] : membership.rota_groups;
              if (!person) return null;

              return (
                <div key={membership.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  {isAdmin ? (
                    <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                      <div className="rounded-2xl bg-slate-50 p-4 xl:w-64">
                        <p className="text-lg font-semibold text-slate-950">{person.first_name} {person.last_name}</p>
                        <p className="mt-1 text-sm text-slate-600">{rotaGroup?.name || "Rota"}</p>
                        <div className="mt-3 flex flex-wrap gap-2 text-xs">
                          <span className="rounded-full bg-white px-3 py-1 font-semibold text-slate-700">{membership.role || "crew"}</span>
                          <span className={`rounded-full px-3 py-1 font-semibold ${person.is_active ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-700"}`}>
                            {person.is_active ? "Active" : "Inactive"}
                          </span>
                        </div>
                      </div>

                      <div className="flex-1 space-y-3">
                        <form action={updateCrewMember} className="grid gap-3 md:grid-cols-2 xl:grid-cols-6">
                          <input type="hidden" name="person_id" value={person.id} />
                          <input type="hidden" name="membership_id" value={membership.id} />
                          <input name="first_name" defaultValue={person.first_name || ""} required className="min-h-11 rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                          <input name="last_name" defaultValue={person.last_name || ""} required className="min-h-11 rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                          <input name="mobile" defaultValue={person.mobile || ""} className="min-h-11 rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                          <input name="email" type="email" defaultValue={person.email || ""} className="min-h-11 rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                          <input value={rotaGroup?.name || "Rota"} disabled className="min-h-11 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500" />
                          <select name="role" defaultValue={membership.role || "crew"} className="min-h-11 rounded-xl border border-slate-300 px-3 py-2 text-sm">
                            <option value="crew">Crew</option>
                            <option value="admin">Admin</option>
                          </select>
                          <label className="md:col-span-2 xl:col-span-6 flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-700">
                            <input type="checkbox" name="is_active" defaultChecked={!!person.is_active} />
                            Active crew member
                          </label>
                          <div className="md:col-span-2 xl:col-span-6 flex flex-col gap-2 sm:flex-row">
                            <button className="w-full rounded-full bg-slate-900 px-4 py-3 text-sm font-semibold text-white sm:w-auto sm:py-2">Save changes</button>
                          </div>
                        </form>

                        <form action={deleteCrewMember}>
                          <input type="hidden" name="person_id" value={person.id} />
                          <input type="hidden" name="membership_id" value={membership.id} />
                          <ConfirmButton message={`Delete crew member ${person.first_name} ${person.last_name}? This removes their person record and membership.`} className="w-full rounded-full border border-rose-300 px-4 py-3 text-sm font-semibold text-rose-700 hover:bg-rose-50 sm:w-auto sm:py-2">
                            Delete crew member
                          </ConfirmButton>
                        </form>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="text-lg font-semibold text-slate-950">{person.first_name} {person.last_name}</p>
                        <p className="text-sm text-slate-600">{rotaGroup?.name || "Rota"} · {membership.role || "crew"}</p>
                        <p className="text-sm text-slate-600">{person.email || "No email saved"}</p>
                        <p className="text-sm text-slate-600">{person.mobile || "No mobile saved"}</p>
                      </div>
                      <span className={`rounded-full px-3 py-1 text-xs font-semibold ${person.is_active ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-700"}`}>
                        {person.is_active ? "Active" : "Inactive"}
                      </span>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </section>
      </div>
    </main>
  );
}

