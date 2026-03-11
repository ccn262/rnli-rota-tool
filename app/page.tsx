import Link from "next/link";
import { acceptOpenCoverRequest, cancelOpenCoverRequest } from "@/app/actions";
import { createClient } from "@/lib/supabase/server";
import { getActiveCrewSession, isAdminRole } from "@/lib/session";
import { formatDisplayDate, getMondayDateString, getTodayDateString } from "@/lib/dates";

type SimpleGroup = { name: string | null };
type SimplePerson = { first_name: string | null; last_name: string | null };

type DashboardShift = {
  id: string;
  shift_date: string;
  weekday_name: string | null;
  status?: string | null;
  start_time: string | null;
  end_time: string | null;
  assignment_method?: string | null;
  locked?: boolean | null;
  primary_membership_id?: string | null;
  rota_group_id?: string;
  rota_groups?: SimpleGroup | SimpleGroup[] | null;
  rota_memberships?:
    | {
        id?: string;
        people: SimplePerson | SimplePerson[] | null;
      }
    | {
        id?: string;
        people: SimplePerson | SimplePerson[] | null;
      }[]
    | null;
};

type DashboardRequest = {
  id: string;
  requester_membership_id: string;
  status: string | null;
  shifts:
    | {
        id: string;
        rota_group_id: string;
        shift_date: string;
        weekday_name: string | null;
        start_time: string | null;
        end_time: string | null;
        rota_groups: SimpleGroup | SimpleGroup[] | null;
      }
    | {
        id: string;
        rota_group_id: string;
        shift_date: string;
        weekday_name: string | null;
        start_time: string | null;
        end_time: string | null;
        rota_groups: SimpleGroup | SimpleGroup[] | null;
      }[]
    | null;
  requester:
    | {
        people: SimplePerson | SimplePerson[] | null;
      }
    | {
        people: SimplePerson | SimplePerson[] | null;
      }[]
    | null;
};

function unwrapJoin<T>(value: T | T[] | null | undefined) {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

function getAssignedCrewName(shift: DashboardShift | null) {
  const person = unwrapJoin(unwrapJoin(shift?.rota_memberships)?.people);
  return person ? `${person.first_name} ${person.last_name}` : null;
}

function getRotaName(groupish: SimpleGroup | SimpleGroup[] | null | undefined) {
  return unwrapJoin(groupish)?.name || null;
}

function getPersonName(personish: SimplePerson | SimplePerson[] | null | undefined) {
  const person = unwrapJoin(personish);
  return person ? `${person.first_name} ${person.last_name}` : "Unknown crew";
}

export default async function HomePage() {
  const supabase = await createClient();
  const session = await getActiveCrewSession();
  const weekStart = getMondayDateString();
  const today = getTodayDateString();

  const { data: rotaGroups } = await supabase.from("rota_groups").select("id, name, description").order("name");
  const activeRotaId = session?.rotaGroupId || rotaGroups?.[0]?.id;

  const [crewCountResult, openRequestResult, rotaCountResult, nextShiftResult, openRequestsResult] = await Promise.all([
    supabase.from("people").select("id", { count: "exact", head: true }).eq("is_active", true),
    supabase.from("shift_requests").select("id", { count: "exact", head: true }).eq("status", "open"),
    supabase.from("rota_groups").select("id", { count: "exact", head: true }),
    session
      ? supabase
          .from("shifts")
          .select(`
            id,
            shift_date,
            weekday_name,
            start_time,
            end_time,
            rota_groups:rota_group_id ( name )
          `)
          .eq("primary_membership_id", session.membershipId)
          .gte("shift_date", today)
          .order("shift_date", { ascending: true })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null as DashboardShift | null, error: null }),
    supabase
      .from("shift_requests")
      .select(`
        id,
        requester_membership_id,
        status,
        shifts:shift_id (
          id,
          rota_group_id,
          shift_date,
          weekday_name,
          start_time,
          end_time,
          rota_groups:rota_group_id ( name )
        ),
        requester:rota_memberships!shift_requests_requester_membership_id_fkey (
          people:person_id ( first_name, last_name )
        )
      `)
      .eq("status", "open")
      .order("created_at", { ascending: false })
      .limit(6),
  ]);

  let currentWeekShifts: DashboardShift[] = [];
  let tonightShift: DashboardShift | null = null;

  if (activeRotaId) {
    const { data: week } = await supabase
      .from("rota_weeks")
      .select("id")
      .eq("rota_group_id", activeRotaId)
      .eq("week_start_date", weekStart)
      .maybeSingle();

    if (week) {
      const { data } = await supabase
        .from("shifts")
        .select(`
          id,
          shift_date,
          weekday_name,
          status,
          start_time,
          end_time,
          assignment_method,
          locked,
          primary_membership_id,
          rota_memberships:primary_membership_id (
            id,
            people:person_id (
              first_name,
              last_name
            )
          )
        `)
        .eq("rota_week_id", week.id)
        .order("shift_date");
      currentWeekShifts = (data || []) as DashboardShift[];
      tonightShift = currentWeekShifts.find((shift) => shift.shift_date === today) || null;
    }
  }

  const coveredCount = currentWeekShifts.filter((shift) => !!shift.primary_membership_id).length;
  const unfilledCount = Math.max(currentWeekShifts.length - coveredCount, 0);
  const myNextShift = nextShiftResult.data as DashboardShift | null;
  const openRequests = (openRequestsResult.data || []) as DashboardRequest[];
  const hasOpenRequests = openRequests.length > 0;

  return (
    <main className="min-h-[calc(100vh-73px)] bg-slate-100 text-slate-900">
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <section className="overflow-hidden rounded-[2rem] bg-slate-950 p-6 text-white shadow-xl">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className="text-sm uppercase tracking-[0.24em] text-orange-300">RNLI Night Cover</p>
              <h1 className="mt-3 text-3xl font-bold sm:text-4xl">Operations dashboard</h1>
              <p className="mt-3 max-w-2xl text-sm text-slate-300 sm:text-base">
                Mobile-first view of upcoming cover, open requests, and the next duty for the signed-in crew member.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:flex">
              <Link href="/calendar" className="rounded-full bg-orange-500 px-4 py-2 text-center text-sm font-semibold text-slate-950">
                Open calendar
              </Link>
              <Link href="/my-shifts" className="rounded-full border border-slate-700 px-4 py-2 text-center text-sm font-semibold">
                My shifts
              </Link>
              {session && isAdminRole(session.role) ? (
                <Link href="/admin" className="rounded-full border border-slate-700 px-4 py-2 text-center text-sm font-semibold">
                  Admin
                </Link>
              ) : null}
            </div>
          </div>

          <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-3xl bg-white/10 p-4">
              <p className="text-xs uppercase tracking-wide text-slate-300">Next shift</p>
              <p className="mt-2 text-2xl font-bold">{myNextShift ? formatDisplayDate(myNextShift.shift_date) : "None"}</p>
              <p className="mt-1 text-sm text-slate-300">{session ? (myNextShift?.weekday_name || "No upcoming duty") : "Login to view"}</p>
            </div>
            <div className="rounded-3xl bg-white/10 p-4">
              <p className="text-xs uppercase tracking-wide text-slate-300">Tonight</p>
              <p className="mt-2 text-2xl font-bold">{getAssignedCrewName(tonightShift) || (tonightShift ? "Uncovered" : "No shift")}</p>
              <p className="mt-1 text-sm text-slate-300">{tonightShift ? `${tonightShift.start_time} - ${tonightShift.end_time}` : "No Monday-Thursday cover tonight"}</p>
            </div>
            <Link href={hasOpenRequests ? "#open-cover-requests" : "/calendar"} className={`rounded-3xl p-4 transition ${hasOpenRequests ? "bg-orange-500 text-slate-950 ring-2 ring-orange-300" : "bg-white/10 text-white"}`}>
              <p className={`text-xs uppercase tracking-wide ${hasOpenRequests ? "text-slate-900/70" : "text-slate-300"}`}>Open requests</p>
              <p className="mt-2 text-2xl font-bold">{openRequestResult.count || 0}</p>
              <p className={`mt-1 text-sm ${hasOpenRequests ? "text-slate-900" : "text-slate-300"}`}>
                {hasOpenRequests ? "Tap to review and accept" : "Crew asking for cover"}
              </p>
            </Link>
            <div className="rounded-3xl bg-white/10 p-4">
              <p className="text-xs uppercase tracking-wide text-slate-300">Week covered</p>
              <p className="mt-2 text-2xl font-bold">{coveredCount}/{currentWeekShifts.length || 4}</p>
              <p className="mt-1 text-sm text-slate-300">{unfilledCount} still open</p>
            </div>
          </div>
        </section>

        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          {[
            ["Active crew", String(crewCountResult.count || 0), "Available in system"],
            ["Rota groups", String(rotaCountResult.count || 0), "Operational boards"],
            ["Open requests", String(openRequestResult.count || 0), hasOpenRequests ? "Action needed" : "Awaiting cover"],
            ["Week covered", `${coveredCount}/${currentWeekShifts.length || 4}`, `${unfilledCount} still open`],
            ["My rota", session?.rotaGroup?.name || "Not selected", session ? (session.role || "crew") : "Login to view"],
          ].map(([label, value, hint]) => (
            <div key={label} className={`rounded-2xl border bg-white p-4 shadow-sm ${label === "Open requests" && hasOpenRequests ? "border-orange-300 bg-orange-50" : "border-slate-200"}`}>
              <p className="text-sm text-slate-500">{label}</p>
              <p className="mt-2 text-3xl font-bold text-slate-950">{value}</p>
              <p className="mt-1 text-sm text-slate-600">{hint}</p>
            </div>
          ))}
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-3">
          <section className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold">This week’s cover board</h2>
                <p className="text-sm text-slate-500">Monday to Thursday night cover overview.</p>
              </div>
              <Link href="/rotas" className="rounded-full border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700">
                Manage rotas
              </Link>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {currentWeekShifts.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 p-5 text-sm text-slate-500 sm:col-span-2 xl:col-span-4">
                  No current week generated yet.
                </div>
              ) : (
                currentWeekShifts.map((shift) => {
                  const covered = !!getAssignedCrewName(shift);
                  return (
                    <div key={shift.id} className={`rounded-2xl border p-4 ${covered ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50"}`}>
                      <p className="text-sm font-semibold text-slate-500">{shift.weekday_name}</p>
                      <p className="mt-1 text-sm text-slate-700">{formatDisplayDate(shift.shift_date)}</p>
                      <p className="mt-3 text-lg font-semibold text-slate-950">{getAssignedCrewName(shift) || "Uncovered"}</p>
                      <p className="text-sm text-slate-600">{shift.start_time} - {shift.end_time}</p>
                      <div className="mt-3 flex flex-wrap gap-2 text-xs">
                        <span className="rounded-full bg-white px-2 py-1 text-slate-700">{shift.status || "unknown"}</span>
                        <span className="rounded-full bg-white px-2 py-1 text-slate-700">{shift.assignment_method || "manual"}</span>
                        {shift.locked ? <span className="rounded-full bg-slate-900 px-2 py-1 text-white">Locked</span> : null}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          <section className="space-y-6">
            <div id="open-cover-requests" className={`rounded-2xl border p-5 shadow-sm ${hasOpenRequests ? "border-orange-300 bg-orange-50" : "border-slate-200 bg-white"}`}>
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-xl font-semibold">Open cover requests</h2>
                <Link href="/calendar" className="rounded-full border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700">
                  Open calendar
                </Link>
              </div>
              <div className="mt-4 space-y-3">
                {!hasOpenRequests ? (
                  <p className="text-sm text-slate-500">No open requests right now.</p>
                ) : (
                  openRequests.map((request) => {
                    const requestShift = unwrapJoin(request.shifts);
                    const requester = unwrapJoin(request.requester);
                    const ownRequest = session && request.requester_membership_id === session.membershipId;
                    return (
                      <div key={request.id} className="rounded-2xl border border-white/70 bg-white p-4">
                        <p className="text-sm font-medium text-slate-500">{getRotaName(requestShift?.rota_groups) || "Rota"}</p>
                        <p className="text-base font-semibold text-slate-950">{requestShift?.weekday_name || "Shift"}</p>
                        <p className="text-sm text-slate-600">{requestShift?.shift_date ? formatDisplayDate(requestShift.shift_date, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "No date"}</p>
                        <p className="mt-1 text-sm text-slate-600">Offered by {getPersonName(requester?.people)}</p>
                        <p className="text-sm text-slate-600">{requestShift?.start_time} - {requestShift?.end_time}</p>
                        <div className="mt-4 flex flex-wrap gap-2">
                          {ownRequest ? (
                            <form action={cancelOpenCoverRequest}>
                              <input type="hidden" name="request_id" value={request.id} />
                              <input type="hidden" name="rota_group_id" value={requestShift?.rota_group_id || session?.rotaGroupId || ""} />
                              <button className="rounded-full border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700">Cancel request</button>
                            </form>
                          ) : session ? (
                            <form action={acceptOpenCoverRequest}>
                              <input type="hidden" name="request_id" value={request.id} />
                              <input type="hidden" name="volunteer_membership_id" value={session.membershipId} />
                              <input type="hidden" name="rota_group_id" value={requestShift?.rota_group_id || session.rotaGroupId} />
                              <button className="rounded-full bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700">Accept cover</button>
                            </form>
                          ) : (
                            <Link href="/login" className="rounded-full bg-orange-500 px-4 py-2 text-sm font-semibold text-slate-950">Login to accept</Link>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-xl font-semibold">Crew access</h2>
              {session ? (
                <div className="mt-4 space-y-2 text-sm text-slate-600">
                  <p>Signed in as <span className="font-semibold text-slate-900">{session.person?.first_name} {session.person?.last_name}</span>.</p>
                  <p>Role: <span className="font-semibold text-slate-900">{session.role || "crew"}</span></p>
                  <div className="flex flex-wrap gap-2 pt-2">
                    <Link href="/profile" className="rounded-full bg-slate-900 px-3 py-2 text-white">Open profile</Link>
                    <Link href="/crew" className="rounded-full border border-slate-300 px-3 py-2">Crew list</Link>
                    {isAdminRole(session.role) ? <Link href="/admin" className="rounded-full border border-slate-300 px-3 py-2">Admin tools</Link> : null}
                  </div>
                </div>
              ) : (
                <div className="mt-4">
                  <p className="text-sm text-slate-600">Choose a crew account to enable role-based pages and profile controls.</p>
                  <Link href="/login" className="mt-3 inline-flex rounded-full bg-orange-500 px-4 py-2 text-sm font-semibold text-slate-950">Crew login</Link>
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-xl font-semibold">Next duty details</h2>
              {myNextShift ? (
                <div className="mt-4 space-y-2 text-sm text-slate-600">
                  <p className="text-lg font-semibold text-slate-950">{myNextShift.weekday_name}</p>
                  <p>{formatDisplayDate(myNextShift.shift_date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
                  <p>{myNextShift.start_time} - {myNextShift.end_time}</p>
                  <p>{getRotaName(myNextShift.rota_groups) || session?.rotaGroup?.name || "Rota"}</p>
                </div>
              ) : (
                <p className="mt-4 text-sm text-slate-500">No upcoming shift is assigned to this membership.</p>
              )}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
