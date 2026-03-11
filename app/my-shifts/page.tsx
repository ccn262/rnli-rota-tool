import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getActiveCrewSession } from "@/lib/session";
import { acceptOpenCoverRequest, cancelOpenCoverRequest, offerShiftForCover } from "@/app/actions";
import { formatDisplayDate, getTodayDateString } from "@/lib/dates";

type SimpleGroup = { name: string | null };
type SimplePerson = { first_name: string | null; last_name: string | null };

type MyShift = {
  id: string;
  rota_group_id: string;
  shift_date: string;
  weekday_name: string | null;
  start_time: string | null;
  end_time: string | null;
  status: string | null;
  assignment_method: string | null;
  primary_membership_id: string | null;
  rota_groups: SimpleGroup | SimpleGroup[] | null;
};

type OpenRequest = {
  id: string;
  status: string | null;
  request_type: string | null;
  requester_membership_id: string;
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
    | { people: SimplePerson | SimplePerson[] | null }
    | { people: SimplePerson | SimplePerson[] | null }[]
    | null;
};

type MyRequest = {
  id: string;
  status: string | null;
  request_type: string | null;
  volunteer_membership_id: string | null;
  shifts:
    | {
        id: string;
        shift_date: string;
        weekday_name: string | null;
        rota_group_id: string;
        rota_groups: SimpleGroup | SimpleGroup[] | null;
      }
    | {
        id: string;
        shift_date: string;
        weekday_name: string | null;
        rota_group_id: string;
        rota_groups: SimpleGroup | SimpleGroup[] | null;
      }[]
    | null;
  volunteer:
    | { people: SimplePerson | SimplePerson[] | null }
    | { people: SimplePerson | SimplePerson[] | null }[]
    | null;
};

function unwrapJoin<T>(value: T | T[] | null | undefined) {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

function getGroupName(group: SimpleGroup | SimpleGroup[] | null | undefined) {
  return unwrapJoin(group)?.name || "Rota";
}

function getPersonName(person: SimplePerson | SimplePerson[] | null | undefined) {
  const resolved = unwrapJoin(person);
  return resolved ? `${resolved.first_name} ${resolved.last_name}` : "Unknown crew";
}

export default async function MyShiftsPage() {
  const session = await getActiveCrewSession();
  const supabase = await createClient();

  if (!session) {
    return (
      <main className="min-h-[calc(100vh-73px)] bg-slate-100">
        <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
          <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-8 text-center shadow-sm">
            <h1 className="text-2xl font-bold text-slate-950">Crew login required</h1>
            <p className="mt-3 text-slate-600">Select a crew account to view your shifts, requests and profile.</p>
            <Link href="/login" className="mt-4 inline-flex rounded-full bg-orange-500 px-4 py-2 font-semibold text-slate-950">
              Open crew login
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const today = getTodayDateString();

  const [{ data: myShifts }, { data: openRequests }, { data: myRequests }] = await Promise.all([
    supabase
      .from("shifts")
      .select(`
        id,
        rota_group_id,
        shift_date,
        weekday_name,
        start_time,
        end_time,
        status,
        assignment_method,
        primary_membership_id,
        rota_groups:rota_group_id ( name )
      `)
      .eq("primary_membership_id", session.membershipId)
      .gte("shift_date", today)
      .order("shift_date", { ascending: true }),
    supabase
      .from("shift_requests")
      .select(`
        id,
        status,
        request_type,
        requester_membership_id,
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
      .order("created_at", { ascending: false }),
    supabase
      .from("shift_requests")
      .select(`
        id,
        status,
        request_type,
        volunteer_membership_id,
        shifts:shift_id (
          id,
          shift_date,
          weekday_name,
          rota_group_id,
          rota_groups:rota_group_id ( name )
        ),
        volunteer:rota_memberships!shift_requests_volunteer_membership_id_fkey (
          people:person_id ( first_name, last_name )
        )
      `)
      .eq("requester_membership_id", session.membershipId)
      .order("created_at", { ascending: false }),
  ]);

  const resolvedMyShifts = (myShifts || []) as MyShift[];
  const resolvedOpenRequests = (openRequests || []) as OpenRequest[];
  const resolvedMyRequests = (myRequests || []) as MyRequest[];
  const shiftIdsWithOpenRequest = new Set(resolvedMyRequests.filter((request) => request.status === "open").map((request) => unwrapJoin(request.shifts)?.id).filter(Boolean));
  const nextShift = resolvedMyShifts[0] || null;

  return (
    <main className="min-h-[calc(100vh-73px)] bg-slate-100 text-slate-900">
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-bold">My shifts</h1>
                  <p className="text-sm text-slate-500">Upcoming cover, open requests, and cover-offer actions.</p>
                </div>
                <Link href="/calendar" className="rounded-full border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700">
                  View calendar
                </Link>
              </div>

              <div className="mt-4 space-y-3">
                {resolvedMyShifts.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-slate-300 p-4 text-sm text-slate-500">No upcoming assigned shifts.</p>
                ) : (
                  resolvedMyShifts.map((shift) => (
                    <div key={shift.id} className="rounded-2xl border border-slate-200 p-4">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                          <p className="text-sm font-medium text-slate-500">{getGroupName(shift.rota_groups)}</p>
                          <p className="text-lg font-semibold text-slate-950">{shift.weekday_name}</p>
                          <p className="text-sm text-slate-600">{formatDisplayDate(shift.shift_date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
                          <p className="mt-1 text-sm text-slate-600">{shift.start_time} - {shift.end_time}</p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-700">{shift.status || "assigned"}</span>
                          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-700">{shift.assignment_method || "manual"}</span>
                        </div>
                      </div>

                      {shiftIdsWithOpenRequest.has(shift.id) ? (
                        <p className="mt-3 inline-flex rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-800">Cover request already open</p>
                      ) : (
                        <form action={offerShiftForCover} className="mt-4">
                          <input type="hidden" name="shift_id" value={shift.id} />
                          <input type="hidden" name="membership_id" value={session.membershipId} />
                          <input type="hidden" name="rota_group_id" value={shift.rota_group_id} />
                          <button className="rounded-full bg-orange-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-orange-400">
                            Offer this shift for cover
                          </button>
                        </form>
                      )}
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-xl font-semibold">Open cover requests</h2>
              <div className="mt-4 space-y-3">
                {resolvedOpenRequests.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-slate-300 p-4 text-sm text-slate-500">No open requests right now.</p>
                ) : (
                  resolvedOpenRequests.map((request) => {
                    const ownRequest = request.requester_membership_id === session.membershipId;
                    const requestShift = unwrapJoin(request.shifts);
                    const requester = unwrapJoin(request.requester);
                    return (
                      <div key={request.id} className="rounded-2xl border border-slate-200 p-4">
                        <p className="text-sm font-medium text-slate-500">{getGroupName(requestShift?.rota_groups)}</p>
                        <p className="text-lg font-semibold text-slate-950">{requestShift?.weekday_name || "Shift"}</p>
                        <p className="text-sm text-slate-600">{requestShift?.shift_date ? formatDisplayDate(requestShift.shift_date, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "No date"}</p>
                        <p className="mt-1 text-sm text-slate-600">Offered by {getPersonName(requester?.people)}</p>
                        <div className="mt-4 flex flex-wrap gap-2">
                          {ownRequest ? (
                            <form action={cancelOpenCoverRequest}>
                              <input type="hidden" name="request_id" value={request.id} />
                              <input type="hidden" name="rota_group_id" value={requestShift?.rota_group_id || session.rotaGroupId} />
                              <button className="rounded-full border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700">Cancel request</button>
                            </form>
                          ) : (
                            <form action={acceptOpenCoverRequest}>
                              <input type="hidden" name="request_id" value={request.id} />
                              <input type="hidden" name="volunteer_membership_id" value={session.membershipId} />
                              <input type="hidden" name="rota_group_id" value={requestShift?.rota_group_id || session.rotaGroupId} />
                              <button className="rounded-full bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700">Cover this shift</button>
                            </form>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-xl font-semibold">My requests</h2>
              <div className="mt-4 space-y-3">
                {resolvedMyRequests.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-slate-300 p-4 text-sm text-slate-500">No request history yet.</p>
                ) : (
                  resolvedMyRequests.map((request) => {
                    const requestShift = unwrapJoin(request.shifts);
                    const volunteer = unwrapJoin(request.volunteer);
                    return (
                      <div key={request.id} className="rounded-2xl border border-slate-200 p-4">
                        <p className="text-sm font-medium text-slate-500">{getGroupName(requestShift?.rota_groups)}</p>
                        <p className="text-base font-semibold text-slate-950">{requestShift?.weekday_name || "Shift"} · {requestShift?.shift_date ? formatDisplayDate(requestShift.shift_date) : "No date"}</p>
                        <div className="mt-2 flex flex-wrap gap-2 text-xs">
                          <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-700">{request.request_type || "open_cover"}</span>
                          <span className={`rounded-full px-3 py-1 ${request.status === "accepted" ? "bg-emerald-100 text-emerald-800" : request.status === "cancelled" ? "bg-slate-200 text-slate-700" : "bg-amber-100 text-amber-800"}`}>
                            {request.status}
                          </span>
                        </div>
                        {request.status === "accepted" && volunteer ? (
                          <p className="mt-2 text-sm text-slate-600">Covered by {getPersonName(volunteer.people)}</p>
                        ) : null}
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          </div>

          <aside className="space-y-6">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-xl font-semibold">Next duty</h2>
              {nextShift ? (
                <div className="mt-4 space-y-2 text-sm text-slate-600">
                  <p className="text-lg font-semibold text-slate-950">{nextShift.weekday_name}</p>
                  <p>{formatDisplayDate(nextShift.shift_date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
                  <p>{nextShift.start_time} - {nextShift.end_time}</p>
                  <p>{getGroupName(nextShift.rota_groups)}</p>
                </div>
              ) : (
                <p className="mt-4 text-sm text-slate-500">No upcoming duty is assigned to this membership.</p>
              )}
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-xl font-semibold">My account</h2>
              <div className="mt-4 space-y-2 text-sm text-slate-600">
                <p>{session.person?.first_name} {session.person?.last_name}</p>
                <p>{session.person?.email || "No email saved"}</p>
                <p>{session.person?.mobile || "No mobile saved"}</p>
                <p>Role: {session.role || "crew"}</p>
              </div>
              <Link href="/profile" className="mt-4 inline-flex rounded-full bg-slate-900 px-4 py-2 text-sm font-semibold text-white">Edit profile</Link>
            </section>
          </aside>
        </div>
      </div>
    </main>
  );
}
