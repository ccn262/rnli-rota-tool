import Link from "next/link";
import { offerShiftForCover } from "@/app/actions";
import { getActiveCrewSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

type SimpleGroup = { name: string | null };
type SimplePerson = { first_name: string | null; last_name: string | null };

type CalendarShift = {
  id: string;
  rota_group_id: string;
  primary_membership_id: string | null;
  shift_date: string;
  weekday_name: string | null;
  status: string | null;
  rota_groups: SimpleGroup | SimpleGroup[] | null;
  rota_memberships:
    | {
        people: SimplePerson | SimplePerson[] | null;
      }
    | {
        people: SimplePerson | SimplePerson[] | null;
      }[]
    | null;
};

type CalendarRequest = {
  id: string;
  status: string | null;
  shift_id?: string | null;
  requester_membership_id?: string | null;
  shifts: { shift_date: string | null } | { shift_date: string | null }[] | null;
};

function unwrapJoin<T>(value: T | T[] | null | undefined) {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

function monthBounds(monthParam?: string) {
  const base = monthParam ? new Date(`${monthParam}-01T00:00:00`) : new Date();
  const start = new Date(base.getFullYear(), base.getMonth(), 1);
  const end = new Date(base.getFullYear(), base.getMonth() + 1, 0);
  return {
    start,
    end,
    monthValue: `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}`,
    title: start.toLocaleDateString("en-GB", { month: "long", year: "numeric" }),
  };
}

function ymd(d: Date) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getCrewName(shift: CalendarShift) {
  const membership = unwrapJoin(shift.rota_memberships);
  const person = unwrapJoin(membership?.people);
  return person ? `${person.first_name} ${person.last_name}` : "Unassigned";
}

function getRotaName(shift: CalendarShift) {
  return unwrapJoin(shift.rota_groups)?.name || "Rota";
}

export default async function CalendarPage({
  searchParams,
}: {
  searchParams?: Promise<{ month?: string }>;
}) {
  const params = (await searchParams) || {};
  const { start, end, monthValue, title } = monthBounds(params.month);
  const prev = new Date(start.getFullYear(), start.getMonth() - 1, 1);
  const next = new Date(start.getFullYear(), start.getMonth() + 1, 1);

  const supabase = await createClient();
  const session = await getActiveCrewSession();
  const [{ data: shifts }, { data: requests }] = await Promise.all([
    supabase
      .from("shifts")
      .select(`
        id,
        rota_group_id,
        primary_membership_id,
        shift_date,
        weekday_name,
        status,
        rota_groups:rota_group_id ( name ),
        rota_memberships:primary_membership_id (
          people:person_id ( first_name, last_name )
        )
      `)
      .gte("shift_date", ymd(start))
      .lte("shift_date", ymd(end))
      .order("shift_date"),
    supabase
      .from("shift_requests")
      .select(`
        id,
        shift_id,
        requester_membership_id,
        status,
        shifts:shift_id ( shift_date )
      `)
      .eq("status", "open"),
  ]);

  const openRequestsByDate = new Map<string, number>();
  const myOpenRequestShiftIds = new Set<string>();
  for (const req of (requests || []) as CalendarRequest[]) {
    const date = unwrapJoin(req.shifts)?.shift_date;
    if (date) {
      openRequestsByDate.set(date, (openRequestsByDate.get(date) || 0) + 1);
    }
    if (session && req.requester_membership_id === session.membershipId && req.shift_id) {
      myOpenRequestShiftIds.add(req.shift_id);
    }
  }

  const shiftsByDate = new Map<string, CalendarShift[]>();
  for (const shift of (shifts || []) as CalendarShift[]) {
    const list = shiftsByDate.get(shift.shift_date) || [];
    list.push(shift);
    shiftsByDate.set(shift.shift_date, list);
  }

  const days: Date[] = [];
  for (let d = 1; d <= end.getDate(); d += 1) {
    days.push(new Date(start.getFullYear(), start.getMonth(), d));
  }

  const weekStart = new Date(start);
  while (weekStart.getDay() !== 1) {
    weekStart.setDate(weekStart.getDate() - 1);
  }
  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart);
    d.setDate(weekStart.getDate() + i);
    return d;
  });

  return (
    <main className="min-h-[calc(100vh-73px)] bg-slate-100 text-slate-900">
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-3xl font-bold">Calendar</h1>
            <p className="mt-2 text-slate-600">Weekly and monthly view of shift cover and open requests.</p>
          </div>
          <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto sm:items-center">
            <Link href={`/calendar?month=${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, "0")}`} className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700">
              Previous
            </Link>
            <form method="get" className="w-full sm:w-auto">
              <input type="month" name="month" defaultValue={monthValue} className="w-full rounded-full border border-slate-300 bg-white px-4 py-2 text-sm" />
            </form>
            <Link href={`/calendar?month=${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}`} className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700">
              Next
            </Link>
          </div>
        </div>

        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xl font-semibold">Weekly view</h2>
            <span className="text-sm text-slate-500">Selected week snapshot</span>
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-7">
            {weekDays.map((day) => {
              const key = ymd(day);
              const dayShifts = shiftsByDate.get(key) || [];
              return (
                <div key={key} className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs uppercase tracking-wide text-slate-500">{day.toLocaleDateString("en-GB", { weekday: "short" })}</p>
                  <p className="text-lg font-semibold text-slate-950">{day.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</p>
                  <div className="mt-3 space-y-2">
                    {dayShifts.length === 0 ? (
                      <p className="text-xs text-slate-500">No shift</p>
                    ) : (
                      dayShifts.map((shift) => {
                        const canOffer = !!session && shift.primary_membership_id === session.membershipId;
                        const hasOwnOpenRequest = myOpenRequestShiftIds.has(shift.id);
                        return (
                          <div key={shift.id} className="rounded-xl bg-white p-2 text-xs text-slate-700">
                            <p className="font-semibold text-slate-900">{getRotaName(shift)}</p>
                            <p>{getCrewName(shift)}</p>
                            {canOffer ? (
                              hasOwnOpenRequest ? (
                                <p className="mt-2 inline-flex rounded-full bg-amber-100 px-2 py-1 text-[11px] font-medium text-amber-800">Request open</p>
                              ) : (
                                <form action={offerShiftForCover} className="mt-2">
                                  <input type="hidden" name="shift_id" value={shift.id} />
                                  <input type="hidden" name="membership_id" value={session.membershipId} />
                                  <input type="hidden" name="rota_group_id" value={shift.rota_group_id} />
                                  <button className="rounded-full border border-amber-300 px-2 py-1 text-[11px] font-medium text-amber-800 hover:bg-amber-50">Offer for cover</button>
                                </form>
                              )
                            ) : null}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xl font-semibold">{title}</h2>
            <div className="flex flex-wrap gap-2 text-xs">
              <span className="rounded-full bg-emerald-100 px-3 py-1 text-emerald-800">Covered</span>
              <span className="rounded-full bg-amber-100 px-3 py-1 text-amber-800">Open request</span>
              <span className="rounded-full bg-rose-100 px-3 py-1 text-rose-800">Unassigned</span>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
            {days.map((day) => {
              const key = ymd(day);
              const dayShifts = shiftsByDate.get(key) || [];
              const openCount = openRequestsByDate.get(key) || 0;
              const hasCovered = dayShifts.some((shift) => getCrewName(shift) !== "Unassigned");
              const hasUnassigned = dayShifts.some((shift) => getCrewName(shift) === "Unassigned");
              const stateClass = openCount > 0
                ? "border-amber-200 bg-amber-50"
                : hasUnassigned
                  ? "border-rose-200 bg-rose-50"
                  : hasCovered
                    ? "border-emerald-200 bg-emerald-50"
                    : "border-slate-200 bg-slate-50";

              return (
                <div key={key} className={`min-h-40 rounded-2xl border p-3 ${stateClass}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs uppercase tracking-wide text-slate-500">{day.toLocaleDateString("en-GB", { weekday: "short" })}</p>
                      <p className="text-2xl font-bold text-slate-950">{day.getDate()}</p>
                    </div>
                    {openCount > 0 ? <span className="rounded-full bg-white px-2 py-1 text-xs font-semibold text-amber-800">{openCount} req</span> : null}
                  </div>

                  <div className="mt-3 space-y-2">
                    {dayShifts.length === 0 ? (
                      <p className="text-xs text-slate-500">No shift</p>
                    ) : (
                      dayShifts.map((shift) => {
                        const canOffer = !!session && shift.primary_membership_id === session.membershipId;
                        const hasOwnOpenRequest = myOpenRequestShiftIds.has(shift.id);
                        return (
                          <div key={shift.id} className="rounded-xl bg-white/80 p-2 text-xs text-slate-700">
                            <p className="font-semibold text-slate-900">{getRotaName(shift)}</p>
                            <p>{shift.weekday_name || "Night shift"}</p>
                            <p>{getCrewName(shift)}</p>
                            {canOffer ? (
                              hasOwnOpenRequest ? (
                                <p className="mt-2 inline-flex rounded-full bg-amber-100 px-2 py-1 text-[11px] font-medium text-amber-800">Request open</p>
                              ) : (
                                <form action={offerShiftForCover} className="mt-2">
                                  <input type="hidden" name="shift_id" value={shift.id} />
                                  <input type="hidden" name="membership_id" value={session.membershipId} />
                                  <input type="hidden" name="rota_group_id" value={shift.rota_group_id} />
                                  <button className="rounded-full border border-amber-300 px-2 py-1 text-[11px] font-medium text-amber-800 hover:bg-amber-50">Offer for cover</button>
                                </form>
                              )
                            ) : null}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </main>
  );
}
