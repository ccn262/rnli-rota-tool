import Link from "next/link";
import {
  autoAssignWeekForRota,
  autoAssignWeeksAheadForRota,
  clearFutureRotaData,
  createRotaGroup,
  deleteRotaGroup,
  generateWeekForRota,
  generateWeeksAheadForRota,
  updateRotaGroup,
} from "@/app/actions";
import ConfirmButton from "@/components/ConfirmButton";
import { loadRecentAuditEvents } from "@/lib/audit";
import { getMondayDateString } from "@/lib/dates";
import { getActiveCrewSession, isAdminRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

function unwrapJoin<T>(value: T | T[] | null | undefined) {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

function formatAuditAction(action: string) {
  return action.replace(/[._]/g, " ");
}

export default async function AdminPage({
  searchParams,
}: {
  searchParams?: Promise<{ success?: string; error?: string }>;
}) {
  const session = await getActiveCrewSession();
  const supabase = await createClient();
  const params = (await searchParams) || {};

  if (!session || !isAdminRole(session.role)) {
    return (
      <main className="min-h-[calc(100vh-73px)] bg-slate-100 text-slate-900">
        <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
          <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-8 text-center shadow-sm">
            <h1 className="text-2xl font-bold text-slate-950">Admin access required</h1>
            <p className="mt-3 text-slate-600">Sign in with an admin membership to manage crew and rota settings.</p>
            <Link href="/login" className="mt-4 inline-flex rounded-full bg-orange-500 px-4 py-2 font-semibold text-slate-950">
              Open crew login
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const [{ count: crewCount }, { count: rotaCount }, { count: requestCount }, { data: rotaGroups }, auditEvents] = await Promise.all([
    supabase.from("rota_memberships").select("id", { count: "exact", head: true }),
    supabase.from("rota_groups").select("id", { count: "exact", head: true }),
    supabase.from("shift_requests").select("id", { count: "exact", head: true }).eq("status", "open"),
    supabase.from("rota_groups").select("id, name, description").order("name", { ascending: true }),
    loadRecentAuditEvents(12),
  ]);

  return (
    <main className="min-h-[calc(100vh-73px)] bg-slate-100 text-slate-900">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <section className="rounded-3xl bg-slate-950 p-5 text-white shadow-xl sm:p-6">
          <p className="text-sm uppercase tracking-[0.24em] text-orange-300">Admin</p>
          <h1 className="mt-3 text-3xl font-bold">Control room</h1>
          <p className="mt-3 max-w-2xl text-sm text-slate-300">Manage crew, generate upcoming weeks, maintain rota groups, rebuild future rota data, and review recent operational changes from one mobile-friendly admin hub.</p>
        </section>

        {params.success ? (
          <div className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">{params.success}</div>
        ) : null}
        {params.error ? (
          <div className="mt-6 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{params.error}</div>
        ) : null}

        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-sm text-slate-500">Crew memberships</p>
            <p className="mt-2 text-3xl font-bold text-slate-950">{crewCount || 0}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-sm text-slate-500">Rota groups</p>
            <p className="mt-2 text-3xl font-bold text-slate-950">{rotaCount || 0}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-sm text-slate-500">Open requests</p>
            <p className="mt-2 text-3xl font-bold text-slate-950">{requestCount || 0}</p>
          </div>
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-3">
          <Link href="/crew" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm hover:border-orange-300">
            <h2 className="text-xl font-semibold">Crew management</h2>
            <p className="mt-2 text-sm text-slate-600">View, add, edit, delete, and change admin or crew roles.</p>
          </Link>
          <a href="#calendar-tools" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm hover:border-orange-300">
            <h2 className="text-xl font-semibold">Calendar tools</h2>
            <p className="mt-2 text-sm text-slate-600">Generate and auto-assign upcoming weeks from admin only.</p>
          </a>
          <a href="#rota-management" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm hover:border-orange-300">
            <h2 className="text-xl font-semibold">Rota settings</h2>
            <p className="mt-2 text-sm text-slate-600">Create, rename, delete, and open rota boards from admin only.</p>
          </a>
        </div>

        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold">Recent activity</h2>
              <p className="mt-1 text-sm text-slate-600">Latest admin and crew actions captured by the audit log.</p>
            </div>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">Live log</span>
          </div>
          <div className="mt-4 space-y-3">
            {auditEvents.length === 0 ? (
              <p className="text-sm text-slate-500">No audit events yet. Run the audit migration and then use the app normally to populate this feed.</p>
            ) : (
              auditEvents.map((event) => {
                const actor = unwrapJoin(event.actor_people as { first_name: string | null; last_name: string | null } | { first_name: string | null; last_name: string | null }[] | null);
                const rota = unwrapJoin(event.rota_groups as { name: string | null } | { name: string | null }[] | null);
                const label = typeof event.action === "string" ? formatAuditAction(event.action) : "activity";
                return (
                  <div key={event.id} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <p className="text-sm font-semibold capitalize text-slate-950">{label}</p>
                        <p className="mt-1 text-sm text-slate-600">
                          {(actor?.first_name || actor?.last_name) ? `${actor?.first_name || ""} ${actor?.last_name || ""}`.trim() : "System"}
                          {rota?.name ? ` · ${rota.name}` : ""}
                          {event.actor_role ? ` · ${event.actor_role}` : ""}
                        </p>
                      </div>
                      <p className="text-xs text-slate-500">{new Date(event.created_at).toLocaleString("en-GB")}</p>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        <section id="calendar-tools" className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-xl font-semibold">Calendar tools</h2>
              <p className="mt-1 text-sm text-slate-600">Build and assign upcoming weeks here, while the Calendar page stays focused on the live board.</p>
            </div>
            <Link href="/calendar" className="rounded-full border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
              Open calendar
            </Link>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <form action={generateWeekForRota} className="rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:p-5">
              <h3 className="text-lg font-semibold text-slate-950">Generate current week</h3>
              <p className="mt-1 text-sm text-slate-600">Creates the current week if it does not already exist.</p>
              <select name="rota_group_id" defaultValue={session.rotaGroupId} required className="mt-4 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm">
                {(rotaGroups || []).map((rota) => (
                  <option key={rota.id} value={rota.id}>{rota.name}</option>
                ))}
              </select>
              <button className="mt-3 w-full rounded-full border border-slate-300 bg-white px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-100 sm:w-auto sm:py-2">
                Generate this week
              </button>
            </form>

            <form action={autoAssignWeekForRota} className="rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:p-5">
              <h3 className="text-lg font-semibold text-slate-950">Auto-assign current week</h3>
              <p className="mt-1 text-sm text-slate-600">Uses preferences, blocked nights, max nights, and away dates.</p>
              <select name="rota_group_id" defaultValue={session.rotaGroupId} required className="mt-4 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm">
                {(rotaGroups || []).map((rota) => (
                  <option key={rota.id} value={rota.id}>{rota.name}</option>
                ))}
              </select>
              <ConfirmButton message="Auto-assign this week for the selected rota? Existing weekly assignments may change." className="mt-3 w-full rounded-full bg-slate-900 px-4 py-3 text-sm font-medium text-white hover:bg-slate-700 sm:w-auto sm:py-2">
                Auto assign this week
              </ConfirmButton>
            </form>

            <form action={generateWeeksAheadForRota} className="rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:p-5">
              <h3 className="text-lg font-semibold text-slate-950">Generate future weeks</h3>
              <p className="mt-1 text-sm text-slate-600">Build a batch of upcoming rota weeks from the current Monday onward.</p>
              <select name="rota_group_id" defaultValue={session.rotaGroupId} required className="mt-4 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm">
                {(rotaGroups || []).map((rota) => (
                  <option key={rota.id} value={rota.id}>{rota.name}</option>
                ))}
              </select>
              <select name="weeks_ahead" defaultValue="4" className="mt-3 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm">
                <option value="4">Next 4 weeks</option>
                <option value="8">Next 8 weeks</option>
                <option value="12">Next 12 weeks</option>
              </select>
              <button className="mt-3 w-full rounded-full border border-slate-300 bg-white px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-100 sm:w-auto sm:py-2">
                Generate weeks
              </button>
            </form>

            <form action={autoAssignWeeksAheadForRota} className="rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:p-5">
              <h3 className="text-lg font-semibold text-slate-950">Auto-assign future weeks</h3>
              <p className="mt-1 text-sm text-slate-600">Fills upcoming weeks using the current availability rules.</p>
              <select name="rota_group_id" defaultValue={session.rotaGroupId} required className="mt-4 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm">
                {(rotaGroups || []).map((rota) => (
                  <option key={rota.id} value={rota.id}>{rota.name}</option>
                ))}
              </select>
              <select name="weeks_ahead" defaultValue="4" className="mt-3 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm">
                <option value="4">Next 4 weeks</option>
                <option value="8">Next 8 weeks</option>
                <option value="12">Next 12 weeks</option>
              </select>
              <ConfirmButton message="Auto-assign upcoming weeks for the selected rota? Future assignments may change." className="mt-3 w-full rounded-full bg-slate-900 px-4 py-3 text-sm font-medium text-white hover:bg-slate-700 sm:w-auto sm:py-2">
                Auto assign weeks
              </ConfirmButton>
            </form>
          </div>
        </section>

        <section id="rota-management" className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-xl font-semibold">Rota management</h2>
              <p className="mt-1 text-sm text-slate-600">Create and maintain rota groups here.</p>
            </div>
          </div>

          <form action={createRotaGroup} className="mt-4 grid gap-3 md:grid-cols-3">
            <input name="name" placeholder="Rota name" required className="min-h-11 rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            <input name="description" placeholder="Description" className="min-h-11 rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            <button type="submit" className="rounded-full bg-slate-900 px-4 py-3 text-sm font-medium text-white hover:bg-slate-700 md:py-2">
              Create rota
            </button>
          </form>

          <div className="mt-5 grid gap-4 lg:grid-cols-2">
            {(rotaGroups || []).map((rota) => (
              <div key={rota.id} className="rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <h3 className="text-lg font-semibold text-slate-950">{rota.name}</h3>
                    <p className="mt-1 text-sm text-slate-600">{rota.description || "No description"}</p>
                  </div>
                  <Link href={`/rotas/${rota.id}`} className="inline-flex rounded-full border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-white">
                    Open board
                  </Link>
                </div>

                <form action={updateRotaGroup} className="mt-4 space-y-3">
                  <input type="hidden" name="rota_group_id" value={rota.id} />
                  <input name="name" defaultValue={rota.name} required className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm" />
                  <input name="description" defaultValue={rota.description || ""} className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm" />
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <button className="w-full rounded-full bg-slate-900 px-4 py-3 text-sm font-semibold text-white sm:w-auto sm:py-2">Save rota</button>
                  </div>
                </form>

                <form action={deleteRotaGroup} className="mt-3">
                  <input type="hidden" name="rota_group_id" value={rota.id} />
                  <ConfirmButton message={`Delete the rota group ${rota.name}? This removes related weeks, shifts, memberships, and requests.`} className="w-full rounded-full border border-rose-300 px-4 py-3 text-sm font-semibold text-rose-700 hover:bg-rose-50 sm:w-auto sm:py-2">
                    Delete rota
                  </ConfirmButton>
                </form>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-6 rounded-2xl border border-amber-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-xl font-semibold">Rebuild calendar data</h2>
              <p className="mt-2 text-sm text-slate-600">Clear one rota from a chosen start date onward, then regenerate it from the admin calendar tools with the corrected date logic.</p>
            </div>
            <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">Destructive</span>
          </div>
          <form action={clearFutureRotaData} className="mt-4 grid gap-3 md:grid-cols-3">
            <select name="rota_group_id" required defaultValue={session.rotaGroupId} className="min-h-11 rounded-xl border border-slate-300 px-3 py-2 text-sm">
              {(rotaGroups || []).map((rota) => (
                <option key={rota.id} value={rota.id}>{rota.name}</option>
              ))}
            </select>
            <input type="date" name="start_date" defaultValue={getMondayDateString()} className="min-h-11 rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            <ConfirmButton message="Clear future rota data for the selected rota from this date onward? This removes future shifts, requests, and rota weeks." className="w-full rounded-full border border-rose-300 px-4 py-3 text-sm font-semibold text-rose-700 hover:bg-rose-50 md:w-auto md:py-2">
              Clear future rota data
            </ConfirmButton>
          </form>
          <p className="mt-3 text-xs text-slate-500">This removes future shifts, related cover requests, and rota weeks for the selected rota from the chosen date onward.</p>
        </section>
      </div>
    </main>
  );
}

