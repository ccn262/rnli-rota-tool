import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getActiveCrewSession, isAdminRole } from "@/lib/session";
import {
  addPersonToRota,
  assignCrewToShift,
  offerShiftForCover,
  removePersonFromRota,
} from "@/app/actions";
import { addDays, formatDisplayDate, getMondayDateString } from "@/lib/dates";

type JoinedPerson = {
  id?: string;
  first_name: string | null;
  last_name: string | null;
  email?: string | null;
  is_active?: boolean | null;
};

type MemberRecord = {
  id: string;
  person_id: string;
  role: string | null;
  people: JoinedPerson | JoinedPerson[] | null;
};

type PersonOption = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  is_active: boolean | null;
};

type ShiftRecord = {
  id: string;
  shift_date: string;
  weekday_name: string | null;
  start_time: string | null;
  end_time: string | null;
  status: string | null;
  primary_membership_id: string | null;
  assignment_method: string | null;
  locked: boolean | null;
  rota_memberships:
    | {
        id: string;
        people: JoinedPerson | JoinedPerson[] | null;
      }
    | {
        id: string;
        people: JoinedPerson | JoinedPerson[] | null;
      }[]
    | null;
};

function unwrapJoin<T>(value: T | T[] | null | undefined) {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

function getWeekNavigation(weekStart: string) {
  return {
    prev: addDays(weekStart, -7),
    next: addDays(weekStart, 7),
  };
}

function getMemberPerson(member: MemberRecord) {
  return unwrapJoin(member.people);
}

function getShiftPerson(shift: ShiftRecord) {
  return unwrapJoin(unwrapJoin(shift.rota_memberships)?.people);
}

export default async function RotaDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ week?: string }>;
}) {
  const { id } = await params;
  const resolvedSearch = await searchParams;
  const supabase = await createClient();
  const session = await getActiveCrewSession();
  const isAdmin = isAdminRole(session?.role);
  const weekStart = resolvedSearch?.week || getMondayDateString();

  const [{ data: rotaGroup }, membersResult, peopleResult, { data: rotaWeek }] = await Promise.all([
    supabase.from("rota_groups").select("id, name, description").eq("id", id).maybeSingle(),
    supabase
      .from("rota_memberships")
      .select(`
        id,
        person_id,
        role,
        people:person_id (
          id,
          first_name,
          last_name,
          email,
          is_active
        )
      `)
      .eq("rota_group_id", id)
      .order("created_at", { ascending: true }),
    supabase
      .from("people")
      .select("id, first_name, last_name, email, is_active")
      .eq("is_active", true)
      .order("last_name", { ascending: true }),
    supabase
      .from("rota_weeks")
      .select("id, week_start_date, status")
      .eq("rota_group_id", id)
      .eq("week_start_date", weekStart)
      .maybeSingle(),
  ]);

  if (!rotaGroup) {
    return (
      <main className="min-h-screen bg-slate-100 text-slate-900">
        <div className="mx-auto max-w-5xl px-6 py-12">
          <h1 className="text-3xl font-bold">Rota not found</h1>
        </div>
      </main>
    );
  }

  const members = (membersResult.data || []) as MemberRecord[];
  const allPeople = (peopleResult.data || []) as PersonOption[];

  let shifts: ShiftRecord[] = [];
  if (rotaWeek) {
    const { data } = await supabase
      .from("shifts")
      .select(`
        id,
        shift_date,
        weekday_name,
        start_time,
        end_time,
        status,
        primary_membership_id,
        assignment_method,
        locked,
        rota_memberships:primary_membership_id (
          id,
          people:person_id (
            first_name,
            last_name
          )
        )
      `)
      .eq("rota_week_id", rotaWeek.id)
      .order("shift_date", { ascending: true });

    shifts = (data || []) as ShiftRecord[];
  }

  const memberPersonIds = new Set(members.map((member) => member.person_id));
  const availablePeopleToAdd = allPeople.filter((person) => !memberPersonIds.has(person.id));
  const { prev, next } = getWeekNavigation(weekStart);

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <div className="mx-auto max-w-6xl px-6 py-12">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <h1 className="text-3xl font-bold">{rotaGroup.name}</h1>
            <p className="mt-2 text-slate-600">{rotaGroup.description || "No description"}</p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Link href="/calendar#calendar-tools" className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
              Calendar tools
            </Link>
            <Link href="/admin#rota-management" className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
              Rota settings
            </Link>
          </div>
        </div>

        <div className="mt-6 rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900 shadow-sm">
          Crew preferences and away dates are now managed from each crew member&apos;s profile. This board stays focused on the current week and assignment changes.
        </div>

        <div className="mt-6 flex items-center justify-between rounded-xl border border-slate-200 bg-white px-5 py-3">
          <Link href={`/rotas/${rotaGroup.id}?week=${prev}`} className="text-sm font-medium text-slate-700 hover:underline">
            Previous Week
          </Link>
          <div className="text-sm font-semibold text-slate-900">Week of {formatDisplayDate(weekStart, { day: "numeric", month: "long", year: "numeric" })}</div>
          <Link href={`/rotas/${rotaGroup.id}?week=${next}`} className="text-sm font-medium text-slate-700 hover:underline">
            Next Week
          </Link>
        </div>

        <div className="mt-8 grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <h2 className="text-xl font-semibold">This week&apos;s cover</h2>
            {!rotaWeek ? (
              <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-white p-6">
                <p className="text-slate-600">No rota week exists yet for this rota.</p>
                {isAdmin ? (
                  <Link href="/calendar#calendar-tools" className="mt-3 inline-flex rounded-full border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                    Generate from calendar tools
                  </Link>
                ) : null}
              </div>
            ) : shifts.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-white p-6">
                <p className="text-slate-600">This week exists, but no shifts have been created yet.</p>
              </div>
            ) : (
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                {shifts.map((shift) => {
                  const assignedPerson = getShiftPerson(shift);
                  return (
                    <div key={shift.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                      <p className="text-sm font-medium text-slate-500">{formatDisplayDate(shift.shift_date)}</p>
                      <h3 className="mt-2 text-xl font-semibold">{shift.weekday_name}</h3>
                      <p className="mt-2 text-slate-700">{shift.start_time} - {shift.end_time}</p>
                      <p className="mt-4 text-sm text-slate-500">Current crew</p>
                      <p className="text-lg font-medium text-slate-900">{assignedPerson ? `${assignedPerson.first_name} ${assignedPerson.last_name}` : "Unassigned"}</p>

                      {isAdmin ? (
                        <form action={assignCrewToShift} className="mt-4">
                          <input type="hidden" name="shift_id" value={shift.id} />
                          <input type="hidden" name="rota_group_id" value={rotaGroup.id} />
                          <select name="membership_id" defaultValue={shift.primary_membership_id ?? ""} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
                            <option value="">Unassigned</option>
                            {members.map((member) => {
                              const person = getMemberPerson(member);
                              if (!person) return null;
                              return <option key={member.id} value={member.id}>{person.first_name} {person.last_name}</option>;
                            })}
                          </select>
                          <button type="submit" className="mt-2 w-full rounded-lg bg-slate-900 px-3 py-2 text-sm text-white hover:bg-slate-700">
                            Assign
                          </button>
                        </form>
                      ) : null}

                      {shift.primary_membership_id ? (
                        <form action={offerShiftForCover} className="mt-3">
                          <input type="hidden" name="shift_id" value={shift.id} />
                          <input type="hidden" name="membership_id" value={shift.primary_membership_id} />
                          <input type="hidden" name="rota_group_id" value={rotaGroup.id} />
                          <button type="submit" className="w-full rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800 hover:bg-amber-100">
                            Offer cover
                          </button>
                        </form>
                      ) : null}

                      <div className="mt-3 flex items-center gap-2">
                        <span className="inline-block rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-700">{shift.status || "unknown"}</span>
                        <span className="inline-block rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-700">{shift.assignment_method || "manual"}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div>
            <h2 className="text-xl font-semibold">Rota crew</h2>
            <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              {isAdmin ? (
                <form action={addPersonToRota} className="space-y-3">
                  <input type="hidden" name="rota_group_id" value={rotaGroup.id} />
                  <select name="person_id" required className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" defaultValue="">
                    <option value="">Select person to add</option>
                    {availablePeopleToAdd.map((person) => (
                      <option key={person.id} value={person.id}>{person.first_name} {person.last_name}</option>
                    ))}
                  </select>
                  <select name="role" defaultValue="crew" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
                    <option value="crew">Crew</option>
                    <option value="admin">Admin</option>
                  </select>
                  <button type="submit" className="w-full rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700">
                    Add person to rota
                  </button>
                </form>
              ) : null}

              <div className="mt-6">
                <h3 className="text-sm font-semibold text-slate-700">Current members</h3>
                <div className="mt-3 space-y-3">
                  {members.length === 0 ? (
                    <p className="text-sm text-slate-500">No crew assigned to this rota yet.</p>
                  ) : (
                    members.map((member) => {
                      const person = getMemberPerson(member);
                      if (!person) return null;

                      return (
                        <div key={member.id} className="rounded-lg border border-slate-200 px-3 py-3">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <p className="text-sm font-medium text-slate-900">{person.first_name} {person.last_name}</p>
                              <p className="text-xs text-slate-500">{person.email || "No email"} · {member.role || "crew"}</p>
                            </div>
                            {isAdmin ? (
                              <form action={removePersonFromRota}>
                                <input type="hidden" name="rota_group_id" value={rotaGroup.id} />
                                <input type="hidden" name="membership_id" value={member.id} />
                                <button type="submit" className="rounded-lg border border-red-200 bg-red-50 px-3 py-1 text-xs font-medium text-red-700 hover:bg-red-100">
                                  Remove
                                </button>
                              </form>
                            ) : null}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
