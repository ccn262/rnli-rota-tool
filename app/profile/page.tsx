import Link from "next/link";
import {
  addMyUnavailability,
  removeMyUnavailability,
  updateMyAvailabilityPreferences,
  updateMyProfile,
} from "@/app/actions";
import ConfirmButton from "@/components/ConfirmButton";
import { formatDisplayDate, getTodayDateString, NIGHT_SHIFT_DAYS } from "@/lib/dates";
import { getActiveCrewSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

type MembershipPreferences = {
  preferred_nights: string[] | null;
  blocked_nights: string[] | null;
  max_nights_per_week: number | null;
  willing_extra_cover: boolean | null;
};

export default async function ProfilePage({
  searchParams,
}: {
  searchParams?: Promise<{ success?: string; error?: string }>;
}) {
  const session = await getActiveCrewSession();
  const supabase = await createClient();
  const params = (await searchParams) || {};

  if (!session) {
    return (
      <main className="min-h-[calc(100vh-73px)] bg-slate-100">
        <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
          <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-8 text-center shadow-sm">
            <h1 className="text-2xl font-bold text-slate-950">Crew login required</h1>
            <p className="mt-3 text-slate-600">Select a crew account to update your profile and view away dates.</p>
            <Link href="/login" className="mt-4 inline-flex rounded-full bg-orange-500 px-4 py-2 font-semibold text-slate-950">
              Open crew login
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const today = getTodayDateString();
  const [{ data: upcomingUnavailability }, { data: upcomingShift }, { data: membership }] = await Promise.all([
    supabase
      .from("crew_unavailability")
      .select("id, start_date, end_date, reason")
      .eq("person_id", session.personId)
      .gte("end_date", today)
      .order("start_date", { ascending: true }),
    supabase
      .from("shifts")
      .select("id, shift_date, weekday_name, start_time, end_time")
      .eq("primary_membership_id", session.membershipId)
      .gte("shift_date", today)
      .order("shift_date", { ascending: true })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("rota_memberships")
      .select("preferred_nights, blocked_nights, max_nights_per_week, willing_extra_cover")
      .eq("id", session.membershipId)
      .maybeSingle(),
  ]);

  const preferences = (membership || {
    preferred_nights: [],
    blocked_nights: [],
    max_nights_per_week: 2,
    willing_extra_cover: true,
  }) as MembershipPreferences;

  return (
    <main className="min-h-[calc(100vh-73px)] bg-slate-100 text-slate-900">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <section className="rounded-3xl bg-slate-950 p-5 text-white shadow-xl sm:p-6">
          <p className="text-sm uppercase tracking-[0.24em] text-orange-300">Profile</p>
          <h1 className="mt-3 text-3xl font-bold">{session.person?.first_name} {session.person?.last_name}</h1>
          <div className="mt-4 flex flex-wrap gap-2 text-xs">
            <span className="rounded-full bg-white/10 px-3 py-1 font-semibold text-white">{session.rotaGroup?.name || "Rota"}</span>
            <span className="rounded-full bg-white/10 px-3 py-1 font-semibold text-white">{session.role || "crew"}</span>
            <span className="rounded-full bg-white/10 px-3 py-1 font-semibold text-white">Mobile ready profile</span>
          </div>
        </section>

        {params.success ? (
          <div className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">{params.success}</div>
        ) : null}
        {params.error ? (
          <div className="mt-6 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{params.error}</div>
        ) : null}

        <div className="mt-6 grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
          <div className="space-y-6">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div>
                <h2 className="text-2xl font-bold">Contact details</h2>
                <p className="text-sm text-slate-500">Update the details used for crew coordination.</p>
              </div>

              <form action={updateMyProfile} className="mt-5 grid gap-3 md:grid-cols-2">
                <input type="hidden" name="person_id" value={session.personId} />
                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700">First name</label>
                  <input name="first_name" defaultValue={session.person?.first_name || ""} className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" required />
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700">Last name</label>
                  <input name="last_name" defaultValue={session.person?.last_name || ""} className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" required />
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700">Mobile</label>
                  <input name="mobile" defaultValue={session.person?.mobile || ""} className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700">Email</label>
                  <input name="email" type="email" defaultValue={session.person?.email || ""} className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <button className="w-full rounded-full bg-slate-900 px-4 py-3 text-sm font-semibold text-white md:col-span-2 md:w-auto md:py-2">Save profile</button>
              </form>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div>
                <h2 className="text-xl font-semibold">Availability preferences</h2>
                <p className="mt-1 text-sm text-slate-500">Set your preferred nights, blocked nights, and weekly limit for auto-assignment.</p>
              </div>

              <form action={updateMyAvailabilityPreferences} className="mt-5 space-y-5">
                <input type="hidden" name="membership_id" value={session.membershipId} />

                <div>
                  <p className="mb-2 text-sm font-medium text-slate-700">Preferred nights</p>
                  <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                    {NIGHT_SHIFT_DAYS.map((day) => (
                      <label key={`preferred-${day}`} className="flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 px-3 py-2">
                        <input type="checkbox" name="preferred_nights" value={day} defaultChecked={(preferences.preferred_nights || []).includes(day)} />
                        <span>{day}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-sm font-medium text-slate-700">Blocked nights</p>
                  <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                    {NIGHT_SHIFT_DAYS.map((day) => (
                      <label key={`blocked-${day}`} className="flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 px-3 py-2">
                        <input type="checkbox" name="blocked_nights" value={day} defaultChecked={(preferences.blocked_nights || []).includes(day)} />
                        <span>{day}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-sm font-medium text-slate-700">Max nights per week</label>
                    <input type="number" min="1" max="4" name="max_nights_per_week" defaultValue={preferences.max_nights_per_week ?? 2} className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                  </div>
                  <label className="flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-700 sm:mt-6">
                    <input type="checkbox" name="willing_extra_cover" defaultChecked={preferences.willing_extra_cover !== false} />
                    Willing to take extra cover
                  </label>
                </div>

                <button className="w-full rounded-full bg-slate-900 px-4 py-3 text-sm font-semibold text-white md:w-auto md:py-2">Save availability preferences</button>
              </form>
            </section>
          </div>

          <div className="space-y-6">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-xl font-semibold">Crew status</h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
                <div className="rounded-2xl bg-slate-50 p-4">
                  <p className="text-xs uppercase tracking-wide text-slate-500">Rota</p>
                  <p className="mt-1 font-semibold text-slate-950">{session.rotaGroup?.name || "Rota"}</p>
                </div>
                <div className="rounded-2xl bg-slate-50 p-4">
                  <p className="text-xs uppercase tracking-wide text-slate-500">Role</p>
                  <p className="mt-1 font-semibold text-slate-950">{session.role || "crew"}</p>
                </div>
              </div>
              <Link href="/my-shifts" className="mt-4 inline-flex rounded-full border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700">
                View my shifts
              </Link>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-xl font-semibold">Next shift</h2>
              {upcomingShift ? (
                <div className="mt-4 space-y-2 text-sm text-slate-600">
                  <p className="text-lg font-semibold text-slate-950">{upcomingShift.weekday_name}</p>
                  <p>{formatDisplayDate(upcomingShift.shift_date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
                  <p>{upcomingShift.start_time} - {upcomingShift.end_time}</p>
                </div>
              ) : (
                <p className="mt-4 text-sm text-slate-500">No upcoming shift assigned.</p>
              )}
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div>
                <h2 className="text-xl font-semibold">Away dates</h2>
                <p className="mt-1 text-sm text-slate-500">Add your own holiday or unavailable dates so future auto-assignment can avoid them.</p>
              </div>

              <form action={addMyUnavailability} className="mt-4 space-y-3">
                <input type="date" name="start_date" required className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                <input type="date" name="end_date" required className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                <input type="text" name="reason" placeholder="Reason (optional)" className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                <button className="w-full rounded-full bg-orange-500 px-4 py-3 text-sm font-semibold text-slate-950 hover:bg-orange-400 md:w-auto md:py-2">Add away dates</button>
              </form>

              <div className="mt-4 space-y-3">
                {(upcomingUnavailability || []).length === 0 ? (
                  <p className="text-sm text-slate-500">No upcoming away dates recorded.</p>
                ) : (
                  (upcomingUnavailability || []).map((entry) => (
                    <div key={entry.id} className="rounded-2xl border border-slate-200 p-4">
                      <p className="text-sm font-medium text-slate-900">{formatDisplayDate(entry.start_date)} to {formatDisplayDate(entry.end_date)}</p>
                      <p className="mt-1 text-sm text-slate-600">{entry.reason || "No reason recorded"}</p>
                      <form action={removeMyUnavailability} className="mt-3">
                        <input type="hidden" name="unavailability_id" value={entry.id} />
                        <ConfirmButton message="Remove these away dates from your profile?" className="w-full rounded-full border border-rose-300 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 sm:w-auto">
                          Remove away dates
                        </ConfirmButton>
                      </form>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      </div>
    </main>
  );
}

