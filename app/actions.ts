"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { tryLinkAuthUserToPersonId, resolveAuthPersonIds } from "@/lib/auth-link";
import { logAuditEvent } from "@/lib/audit";
import { createClient } from "@/lib/supabase/server";
import { getActiveCrewSession, isAdminRole, type ActiveCrewSession } from "@/lib/session";
import { notifyCoverRequestAccepted, notifyCoverRequestCancelled, notifyCoverRequestOpened, notifyRotaAssignmentsUpdated, shouldNotifyUpcomingShift } from "@/lib/notifications";
import { addDays, getMondayDateString, NIGHT_SHIFT_DAYS } from "@/lib/dates";

type MembershipRecord = {
  id: string;
  person_id: string;
  role: string | null;
  preferred_nights: string[] | null;
  blocked_nights: string[] | null;
  max_nights_per_week: number | null;
  willing_extra_cover: boolean | null;
  people: { is_active: boolean | null } | { is_active: boolean | null }[] | null;
};

type ShiftRecord = {
  id: string;
  shift_date: string;
  weekday_name: string;
  locked: boolean | null;
  primary_membership_id?: string | null;
};

function getString(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function getOptionalString(formData: FormData, key: string) {
  const value = getString(formData, key);
  return value || null;
}

function getStringArray(formData: FormData, key: string) {
  return formData
    .getAll(key)
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim())
    .filter(Boolean);
}

function normalizeEmail(value: string | null) {
  return value ? value.trim().toLowerCase() : null;
}

function buildRedirectUrl(path: string, params: Record<string, string | null | undefined>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) {
      search.set(key, value);
    }
  }

  const query = search.toString();
  return query ? `${path}?${query}` : path;
}

function redirectWithMessage(path: string, type: "success" | "error", message: string): never {
  redirect(buildRedirectUrl(path, { [type]: message }));
}

function formatActionError(error: { code?: string | null; message?: string | null }, entityLabel: string) {
  if (error.code === "23505" || error.message?.toLowerCase().includes("duplicate key value")) {
    if (error.message?.includes("people_email_key")) {
      return "That email address is already being used by another crew record.";
    }

    return `${entityLabel} already exists.`;
  }

  return error.message || `Could not save ${entityLabel.toLowerCase()}.`;
}

function unwrapJoin<T>(value: T | T[] | null | undefined) {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

async function requireAdminSession(): Promise<NonNullable<ActiveCrewSession>> {
  const session = await getActiveCrewSession();
  if (!isAdminRole(session?.role)) {
    throw new Error("Admin access required");
  }
  return session as NonNullable<ActiveCrewSession>;
}

async function runAudit(task: () => Promise<unknown>) {
  try {
    await task();
  } catch (error) {
    console.error("Audit error", error);
  }
}
async function runNotification(task: () => Promise<unknown>) {
  try {
    await task();
  } catch (error) {
    console.error("Notification error", error);
  }
}

async function getRotaGroupSummary(rotaGroupId: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("rota_groups").select("id, name").eq("id", rotaGroupId).maybeSingle();
  return data || { id: rotaGroupId, name: "Rota" };
}


async function getPersonSummaryForMembership(membershipId: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("rota_memberships")
    .select(`
      person_id,
      people:person_id (
        first_name,
        last_name,
        email
      )
    `)
    .eq("id", membershipId)
    .maybeSingle();

  if (!data) {
    return null;
  }

  return unwrapJoin(data.people) || null;
}

async function getShiftNotificationDetails(shiftId: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("shifts")
    .select("id, shift_date, weekday_name, start_time, end_time, status, primary_membership_id")
    .eq("id", shiftId)
    .maybeSingle();

  return data || null;
}

async function getUpcomingShiftNotifications(rotaGroupId: string, fromDate = getMondayDateString()) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("shifts")
    .select("id, shift_date, weekday_name, start_time, end_time, status, primary_membership_id")
    .eq("rota_group_id", rotaGroupId)
    .gte("shift_date", fromDate)
    .order("shift_date", { ascending: true });

  return (data || []).filter((shift) => shouldNotifyUpcomingShift(shift.shift_date));
}
async function ensureMembershipExists(membershipId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("rota_memberships")
    .select("id")
    .eq("id", membershipId)
    .maybeSingle();

  if (error || !data) {
    throw new Error("Crew login account not found");
  }
}

async function maybeLinkAuthenticatedUserToMembership(membershipId: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return;
  }

  const { data: membership, error } = await supabase
    .from("rota_memberships")
    .select("person_id")
    .eq("id", membershipId)
    .maybeSingle();

  if (error || !membership?.person_id) {
    return;
  }

  const eligiblePersonIds = await resolveAuthPersonIds(supabase, { id: user.id, email: user.email });
  if (!eligiblePersonIds.includes(membership.person_id)) {
    return;
  }

  await tryLinkAuthUserToPersonId(supabase, user.id, membership.person_id);
}
async function ensureRotaWeek(rotaGroupId: string, weekStart = getMondayDateString()) {
  const supabase = await createClient();

  const { data: existingWeek, error: weekError } = await supabase
    .from("rota_weeks")
    .select("id, rota_group_id, week_start_date")
    .eq("rota_group_id", rotaGroupId)
    .eq("week_start_date", weekStart)
    .maybeSingle();

  if (weekError) {
    throw new Error("Could not check rota week.");
  }

  let rotaWeek = existingWeek;

  if (!rotaWeek) {
    const { data: newWeek, error: insertWeekError } = await supabase
      .from("rota_weeks")
      .insert({
        rota_group_id: rotaGroupId,
        week_start_date: weekStart,
        status: "draft",
      })
      .select("id, rota_group_id, week_start_date")
      .single();

    if (insertWeekError || !newWeek) {
      throw new Error("Could not create rota week.");
    }

    rotaWeek = newWeek;
  }

  return rotaWeek;
}

async function ensureWeekShifts(rotaGroupId: string, rotaWeekId: string, weekStart: string, assignmentMethod: "manual" | "auto") {
  const supabase = await createClient();

  for (const [index, weekdayName] of NIGHT_SHIFT_DAYS.entries()) {
    const shiftDate = addDays(weekStart, index);
    const { data: existingShift } = await supabase
      .from("shifts")
      .select("id")
      .eq("rota_week_id", rotaWeekId)
      .eq("shift_date", shiftDate)
      .maybeSingle();

    if (!existingShift) {
      const { error } = await supabase.from("shifts").insert({
        rota_week_id: rotaWeekId,
        rota_group_id: rotaGroupId,
        shift_date: shiftDate,
        weekday_name: weekdayName,
        start_time: "19:00",
        end_time: "07:00",
        status: "unassigned",
        assignment_method: assignmentMethod,
        locked: false,
      });

      if (error) {
        throw new Error(`Could not create ${weekdayName} shift.`);
      }
    }
  }
}

async function loadEligibleMemberships(rotaGroupId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("rota_memberships")
    .select(`
      id,
      person_id,
      role,
      preferred_nights,
      blocked_nights,
      max_nights_per_week,
      willing_extra_cover,
      people:person_id ( is_active )
    `)
    .eq("rota_group_id", rotaGroupId);

  if (error || !data) {
    throw new Error("Could not load rota members.");
  }

  return (data as MembershipRecord[]).filter((member) => unwrapJoin(member.people)?.is_active !== false);
}

async function loadUnavailabilityEntries(rotaGroupId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("crew_unavailability")
    .select("person_id, start_date, end_date")
    .eq("rota_group_id", rotaGroupId);

  if (error) {
    throw new Error("Could not load unavailability.");
  }

  return data || [];
}

async function loadAssignmentHistory(rotaGroupId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("shifts")
    .select("id, shift_date, weekday_name, primary_membership_id")
    .eq("rota_group_id", rotaGroupId)
    .not("primary_membership_id", "is", null);

  if (error) {
    throw new Error("Could not load historical shifts.");
  }

  return data || [];
}

function isUnavailable(entries: { person_id: string; start_date: string; end_date: string }[], personId: string, shiftDate: string) {
  return entries.some((entry) => entry.person_id === personId && entry.start_date <= shiftDate && entry.end_date >= shiftDate);
}

async function autoAssignWeek(rotaGroupId: string, weekStart = getMondayDateString()) {
  const supabase = await createClient();
  const rotaWeek = await ensureRotaWeek(rotaGroupId, weekStart);
  await ensureWeekShifts(rotaGroupId, rotaWeek.id, weekStart, "auto");

  const [{ data: shifts, error: shiftsError }, members, unavailability, historicalShifts] = await Promise.all([
    supabase
      .from("shifts")
      .select("id, shift_date, weekday_name, locked, primary_membership_id")
      .eq("rota_week_id", rotaWeek.id)
      .order("shift_date", { ascending: true }),
    loadEligibleMemberships(rotaGroupId),
    loadUnavailabilityEntries(rotaGroupId),
    loadAssignmentHistory(rotaGroupId),
  ]);

  if (shiftsError || !shifts) {
    throw new Error("Could not load shifts.");
  }

  const totalAssignments: Record<string, number> = {};
  const weekdayAssignments: Record<string, Record<string, number>> = {};
  const weeklyAssignments: Record<string, number> = {};

  for (const member of members) {
    totalAssignments[member.id] = 0;
    weekdayAssignments[member.id] = {
      Monday: 0,
      Tuesday: 0,
      Wednesday: 0,
      Thursday: 0,
    };
    weeklyAssignments[member.id] = 0;
  }

  for (const shift of historicalShifts) {
    const membershipId = shift.primary_membership_id as string | null;
    const weekdayName = shift.weekday_name as string | null;
    if (!membershipId || !(membershipId in totalAssignments)) {
      continue;
    }

    totalAssignments[membershipId] += 1;

    if (weekdayName && weekdayAssignments[membershipId]?.[weekdayName] !== undefined) {
      weekdayAssignments[membershipId][weekdayName] += 1;
    }

    if (shift.shift_date >= weekStart && shift.shift_date <= addDays(weekStart, 6)) {
      weeklyAssignments[membershipId] += 1;
    }
  }

  for (const shift of shifts as ShiftRecord[]) {
    if (shift.locked) {
      continue;
    }

    const weekdayName = shift.weekday_name;
    const shiftDate = shift.shift_date;

    const eligibleMembers = members.filter((member) => {
      const blocked = member.blocked_nights || [];
      const preferred = member.preferred_nights || [];
      const maxPerWeek = member.max_nights_per_week ?? 2;

      if (blocked.includes(weekdayName)) return false;
      if (weeklyAssignments[member.id] >= maxPerWeek) return false;
      if (isUnavailable(unavailability, member.person_id, shiftDate)) return false;
      if (!preferred.length && member.willing_extra_cover === false) return false;

      return true;
    });

    if (eligibleMembers.length === 0) {
      await supabase
        .from("shifts")
        .update({
          primary_membership_id: null,
          status: "unassigned",
          assignment_method: "auto",
        })
        .eq("id", shift.id);
      continue;
    }

    const ranked = [...eligibleMembers].sort((a, b) => {
      const aPreferred = (a.preferred_nights || []).includes(weekdayName) ? 1 : 0;
      const bPreferred = (b.preferred_nights || []).includes(weekdayName) ? 1 : 0;

      const aScore =
        aPreferred * 30 -
        totalAssignments[a.id] * 10 -
        weeklyAssignments[a.id] * 25 -
        weekdayAssignments[a.id][weekdayName] * 5;
      const bScore =
        bPreferred * 30 -
        totalAssignments[b.id] * 10 -
        weeklyAssignments[b.id] * 25 -
        weekdayAssignments[b.id][weekdayName] * 5;

      return bScore - aScore;
    });

    const selected = ranked[0];

    const { error } = await supabase
      .from("shifts")
      .update({
        primary_membership_id: selected.id,
        status: "assigned",
        assignment_method: "auto",
      })
      .eq("id", shift.id);

    if (error) {
      throw new Error(`Could not assign ${weekdayName}.`);
    }

    totalAssignments[selected.id] += 1;
    weeklyAssignments[selected.id] += 1;
    weekdayAssignments[selected.id][weekdayName] += 1;
  }
}

async function deleteRotaGroupTree(rotaGroupId: string) {
  const supabase = await createClient();
  const { data: shifts } = await supabase.from("shifts").select("id").eq("rota_group_id", rotaGroupId);
  const shiftIds = (shifts || []).map((shift) => shift.id);

  if (shiftIds.length) {
    const { error: requestError } = await supabase.from("shift_requests").delete().in("shift_id", shiftIds);
    if (requestError) throw new Error(requestError.message);
  }

  const { error: shiftsError } = await supabase.from("shifts").delete().eq("rota_group_id", rotaGroupId);
  if (shiftsError) throw new Error(shiftsError.message);

  const { error: weeksError } = await supabase.from("rota_weeks").delete().eq("rota_group_id", rotaGroupId);
  if (weeksError) throw new Error(weeksError.message);

  const { error: unavailabilityError } = await supabase.from("crew_unavailability").delete().eq("rota_group_id", rotaGroupId);
  if (unavailabilityError) throw new Error(unavailabilityError.message);

  const { error: membershipsError } = await supabase.from("rota_memberships").delete().eq("rota_group_id", rotaGroupId);
  if (membershipsError) throw new Error(membershipsError.message);

  const { error: rotaError } = await supabase.from("rota_groups").delete().eq("id", rotaGroupId);
  if (rotaError) throw new Error(rotaError.message);
}

export async function generateCurrentWeek() {
  const supabase = await createClient();
  const { data: rotaGroup, error } = await supabase.from("rota_groups").select("id").limit(1).single();

  if (error || !rotaGroup) {
    throw new Error("No rota group found.");
  }

  const weekStart = getMondayDateString();
  const rotaWeek = await ensureRotaWeek(rotaGroup.id, weekStart);
  await ensureWeekShifts(rotaGroup.id, rotaWeek.id, weekStart, "manual");

  revalidatePath("/");
  redirect("/");
}

export async function addCrewMember(formData: FormData) {
  const adminSession = await requireAdminSession();
  const supabase = await createClient();

  const firstName = getString(formData, "first_name");
  const lastName = getString(formData, "last_name");
  const mobile = getOptionalString(formData, "mobile");
  const email = normalizeEmail(getOptionalString(formData, "email"));
  const rotaGroupId = getString(formData, "rota_group_id");
  const role = getString(formData, "role") || "crew";

  if (!firstName || !lastName || !rotaGroupId) {
    redirectWithMessage("/crew", "error", "First name, last name, and rota are required.");
  }

  const { data: person, error: personError } = await supabase
    .from("people")
    .insert({
      first_name: firstName,
      last_name: lastName,
      mobile,
      email,
      is_active: true,
    })
    .select("id")
    .single();

  if (personError || !person) {
    redirectWithMessage("/crew", "error", formatActionError(personError || {}, "Crew member"));
  }

  const { data: membership, error: membershipError } = await supabase
    .from("rota_memberships")
    .insert({
      rota_group_id: rotaGroupId,
      person_id: person.id,
      role,
      preferred_nights: [],
      blocked_nights: [],
      max_nights_per_week: 2,
      willing_extra_cover: true,
    })
    .select("id")
    .single();

  if (membershipError || !membership) {
    redirectWithMessage("/crew", "error", formatActionError(membershipError || {}, "Crew membership"));
  }

  await runAudit(async () => {
    await logAuditEvent({
      action: "crew.member_added",
      actorSession: adminSession,
      rotaGroupId,
      personId: person.id,
      membershipId: membership.id,
      metadata: { firstName, lastName, role },
    });
  });

  revalidatePath("/crew");
  revalidatePath("/admin");
  revalidatePath(`/rotas/${rotaGroupId}`);
  redirectWithMessage("/crew", "success", `${firstName} ${lastName} added to the crew list.`);
}

export async function assignCrewToShift(formData: FormData) {
  const adminSession = await requireAdminSession();
  const supabase = await createClient();
  const shiftId = getString(formData, "shift_id");
  const membershipId = getString(formData, "membership_id");
  const rotaGroupId = getString(formData, "rota_group_id");

  if (!shiftId) {
    throw new Error("Shift id is required");
  }

  const updateData = membershipId
    ? { primary_membership_id: membershipId, status: "assigned", assignment_method: "manual" }
    : { primary_membership_id: null, status: "unassigned", assignment_method: "manual" };

  const { error } = await supabase.from("shifts").update(updateData).eq("id", shiftId);
  if (error) throw new Error(error.message);

  await runAudit(async () => {
    await logAuditEvent({
      action: membershipId ? "shift.assigned_manual" : "shift.unassigned_manual",
      actorSession: adminSession,
      rotaGroupId,
      membershipId: membershipId || null,
      shiftId,
      metadata: { assignmentMethod: "manual" },
    });
  });

  if (rotaGroupId) {
    await runNotification(async () => {
      const [rotaGroup, shift] = await Promise.all([
        getRotaGroupSummary(rotaGroupId),
        getShiftNotificationDetails(shiftId),
      ]);
      if (!shift || !shouldNotifyUpcomingShift(shift.shift_date)) {
        return;
      }
      await notifyRotaAssignmentsUpdated({
        rotaGroup,
        shifts: [shift],
        label: "the next two weeks",
      });
    });
  }

  revalidatePath("/");
  revalidatePath("/my-shifts");
  if (rotaGroupId) {
    revalidatePath(`/rotas/${rotaGroupId}`);
  }
}

export async function createRotaGroup(formData: FormData) {
  const adminSession = await requireAdminSession();
  const supabase = await createClient();
  const name = getString(formData, "name");
  const description = getOptionalString(formData, "description");

  if (!name) {
    redirectWithMessage("/admin", "error", "Rota name is required.");
  }

  const { data: rotaGroup, error } = await supabase.from("rota_groups").insert({ name, description }).select("id, name").single();
  if (error || !rotaGroup) {
    redirectWithMessage("/admin", "error", formatActionError(error || {}, "Rota"));
  }

  await runAudit(async () => {
    await logAuditEvent({
      action: "rota.created",
      actorSession: adminSession,
      rotaGroupId: rotaGroup.id,
      metadata: { name, description },
    });
  });

  revalidatePath("/rotas");
  revalidatePath("/admin");
  redirectWithMessage("/admin", "success", `Created rota ${name}.`);
}

export async function updateRotaGroup(formData: FormData) {
  const adminSession = await requireAdminSession();
  const supabase = await createClient();
  const rotaGroupId = getString(formData, "rota_group_id");
  const name = getString(formData, "name");
  const description = getOptionalString(formData, "description");

  if (!rotaGroupId || !name) {
    redirectWithMessage("/admin", "error", "Rota name is required.");
  }

  const { error } = await supabase.from("rota_groups").update({ name, description }).eq("id", rotaGroupId);
  if (error) {
    redirectWithMessage("/admin", "error", formatActionError(error, "Rota"));
  }

  await runAudit(async () => {
    await logAuditEvent({
      action: "rota.updated",
      actorSession: adminSession,
      rotaGroupId,
      metadata: { name, description },
    });
  });

  revalidatePath("/rotas");
  revalidatePath(`/rotas/${rotaGroupId}`);
  revalidatePath("/admin");
  redirectWithMessage("/admin", "success", `Saved rota ${name}.`);
}

export async function deleteRotaGroup(formData: FormData) {
  const session = await requireAdminSession();
  const rotaGroupId = getString(formData, "rota_group_id");
  if (!rotaGroupId) {
    redirectWithMessage("/admin", "error", "Rota group id is required.");
  }

  await deleteRotaGroupTree(rotaGroupId);

  await runAudit(async () => {
    await logAuditEvent({
      action: "rota.deleted",
      actorSession: session,
      rotaGroupId,
    });
  });

  if (session.rotaGroupId === rotaGroupId) {
    const cookieStore = await cookies();
    cookieStore.set("rnli_membership_id", "", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
  }

  revalidatePath("/");
  revalidatePath("/rotas");
  revalidatePath("/crew");
  revalidatePath("/admin");
  redirectWithMessage("/admin", "success", "Rota deleted.");
}

export async function generateWeekForRota(formData: FormData) {
  const adminSession = await requireAdminSession();
  const rotaGroupId = getString(formData, "rota_group_id");
  if (!rotaGroupId) throw new Error("Rota group id is required");

  const weekStart = getMondayDateString();
  const rotaWeek = await ensureRotaWeek(rotaGroupId, weekStart);
  await ensureWeekShifts(rotaGroupId, rotaWeek.id, weekStart, "manual");

  await runAudit(async () => {
    await logAuditEvent({
      action: "rota.week_generated",
      actorSession: adminSession,
      rotaGroupId,
      metadata: { weekStart },
    });
  });

  await runNotification(async () => {
    const [rotaGroup, shifts] = await Promise.all([
      getRotaGroupSummary(rotaGroupId),
      getUpcomingShiftNotifications(rotaGroupId, weekStart),
    ]);
    await notifyRotaAssignmentsUpdated({ rotaGroup, shifts, label: "the current week" });
  });

  revalidatePath(`/rotas/${rotaGroupId}`);
}

export async function addPersonToRota(formData: FormData) {
  await requireAdminSession();
  const supabase = await createClient();
  const rotaGroupId = getString(formData, "rota_group_id");
  const personId = getString(formData, "person_id");
  const role = getString(formData, "role") || "crew";

  if (!rotaGroupId || !personId) {
    return;
  }

  const { data: existing } = await supabase
    .from("rota_memberships")
    .select("id")
    .eq("rota_group_id", rotaGroupId)
    .eq("person_id", personId)
    .maybeSingle();

  if (!existing) {
    const { error } = await supabase.from("rota_memberships").insert({
      rota_group_id: rotaGroupId,
      person_id: personId,
      role,
      max_nights_per_week: 2,
      willing_extra_cover: true,
      preferred_nights: [],
      blocked_nights: [],
    });

    if (error) throw new Error(error.message);
  }

  revalidatePath(`/rotas/${rotaGroupId}`);
  revalidatePath("/crew");
}

export async function removePersonFromRota(formData: FormData) {
  await requireAdminSession();
  const supabase = await createClient();
  const rotaGroupId = getString(formData, "rota_group_id");
  const membershipId = getString(formData, "membership_id");

  if (!rotaGroupId || !membershipId) {
    return;
  }

  const { error } = await supabase.from("rota_memberships").delete().eq("id", membershipId).eq("rota_group_id", rotaGroupId);
  if (error) throw new Error(error.message);

  revalidatePath(`/rotas/${rotaGroupId}`);
  revalidatePath("/crew");
}

export async function updateMembershipPreferences(formData: FormData) {
  await requireAdminSession();
  const supabase = await createClient();
  const rotaGroupId = getString(formData, "rota_group_id");
  const membershipId = getString(formData, "membership_id");

  if (!rotaGroupId || !membershipId) {
    return;
  }

  const preferredNights = getStringArray(formData, "preferred_nights");
  const blockedNights = getStringArray(formData, "blocked_nights");
  const maxNightsPerWeek = Number(getString(formData, "max_nights_per_week") || "2");
  const willingExtraCover = formData.get("willing_extra_cover") === "on";

  const { error } = await supabase
    .from("rota_memberships")
    .update({
      preferred_nights: preferredNights,
      blocked_nights: blockedNights,
      max_nights_per_week: Number.isFinite(maxNightsPerWeek) ? maxNightsPerWeek : 2,
      willing_extra_cover: willingExtraCover,
    })
    .eq("id", membershipId)
    .eq("rota_group_id", rotaGroupId);

  if (error) throw new Error(error.message);

  revalidatePath(`/rotas/${rotaGroupId}`);
  revalidatePath("/crew");
}

export async function updateMyAvailabilityPreferences(formData: FormData) {
  const session = await getActiveCrewSession();
  const supabase = await createClient();
  const membershipId = getString(formData, "membership_id");

  if (!session || session.membershipId !== membershipId) {
    throw new Error("Preference access denied");
  }

  const preferredNights = getStringArray(formData, "preferred_nights");
  const blockedNights = getStringArray(formData, "blocked_nights");
  const maxNightsPerWeek = Number(getString(formData, "max_nights_per_week") || "2");
  const willingExtraCover = formData.get("willing_extra_cover") === "on";

  const { error } = await supabase
    .from("rota_memberships")
    .update({
      preferred_nights: preferredNights,
      blocked_nights: blockedNights,
      max_nights_per_week: Number.isFinite(maxNightsPerWeek) ? maxNightsPerWeek : 2,
      willing_extra_cover: willingExtraCover,
    })
    .eq("id", session.membershipId)
    .eq("rota_group_id", session.rotaGroupId);

  if (error) throw new Error(error.message);

  revalidatePath("/profile");
  revalidatePath("/my-shifts");
  revalidatePath(`/rotas/${session.rotaGroupId}`);
}

export async function addMyUnavailability(formData: FormData) {
  const session = await getActiveCrewSession();
  const supabase = await createClient();

  if (!session) {
    throw new Error("Crew login required");
  }

  const startDate = getString(formData, "start_date");
  const endDate = getString(formData, "end_date");
  const reason = getOptionalString(formData, "reason");

  if (!startDate || !endDate) {
    throw new Error("Start and end date are required");
  }

  const { error } = await supabase.from("crew_unavailability").insert({
    rota_group_id: session.rotaGroupId,
    person_id: session.personId,
    start_date: startDate,
    end_date: endDate,
    reason,
  });

  if (error) throw new Error(error.message);

  revalidatePath("/profile");
  revalidatePath("/my-shifts");
  revalidatePath(`/rotas/${session.rotaGroupId}`);
}

export async function removeMyUnavailability(formData: FormData) {
  const session = await getActiveCrewSession();
  const supabase = await createClient();
  const unavailabilityId = getString(formData, "unavailability_id");

  if (!session || !unavailabilityId) {
    throw new Error("Unavailable date access denied");
  }

  const { error } = await supabase
    .from("crew_unavailability")
    .delete()
    .eq("id", unavailabilityId)
    .eq("person_id", session.personId)
    .eq("rota_group_id", session.rotaGroupId);

  if (error) throw new Error(error.message);

  revalidatePath("/profile");
  revalidatePath("/my-shifts");
  revalidatePath(`/rotas/${session.rotaGroupId}`);
}
export async function addUnavailability(formData: FormData) {
  await requireAdminSession();
  const supabase = await createClient();
  const rotaGroupId = getString(formData, "rota_group_id");
  const personId = getString(formData, "person_id");
  const startDate = getString(formData, "start_date");
  const endDate = getString(formData, "end_date");
  const reason = getOptionalString(formData, "reason");

  if (!rotaGroupId || !personId || !startDate || !endDate) {
    return;
  }

  const { error } = await supabase.from("crew_unavailability").insert({
    rota_group_id: rotaGroupId,
    person_id: personId,
    start_date: startDate,
    end_date: endDate,
    reason,
  });

  if (error) throw new Error(error.message);

  revalidatePath(`/rotas/${rotaGroupId}`);
  revalidatePath("/my-shifts");
}

export async function autoAssignWeekForRota(formData: FormData) {
  const adminSession = await requireAdminSession();
  const rotaGroupId = getString(formData, "rota_group_id");
  if (!rotaGroupId) return;

  const weekStart = getMondayDateString();
  await autoAssignWeek(rotaGroupId, weekStart);

  await runAudit(async () => {
    await logAuditEvent({
      action: "rota.week_auto_assigned",
      actorSession: adminSession,
      rotaGroupId,
      metadata: { weekStart },
    });
  });

  await runNotification(async () => {
    const [rotaGroup, shifts] = await Promise.all([
      getRotaGroupSummary(rotaGroupId),
      getUpcomingShiftNotifications(rotaGroupId, weekStart),
    ]);
    await notifyRotaAssignmentsUpdated({ rotaGroup, shifts, label: "the current week" });
  });

  revalidatePath(`/rotas/${rotaGroupId}`);
  revalidatePath("/");
  revalidatePath("/my-shifts");
}

export async function removeUnavailability(formData: FormData) {
  await requireAdminSession();
  const supabase = await createClient();
  const rotaGroupId = getString(formData, "rota_group_id");
  const unavailabilityId = getString(formData, "unavailability_id");

  if (!rotaGroupId || !unavailabilityId) {
    return;
  }

  const { error } = await supabase.from("crew_unavailability").delete().eq("id", unavailabilityId).eq("rota_group_id", rotaGroupId);
  if (error) throw new Error(error.message);

  revalidatePath(`/rotas/${rotaGroupId}`);
  revalidatePath("/my-shifts");
}

export async function generateWeeksAheadForRota(formData: FormData) {
  const adminSession = await requireAdminSession();
  const rotaGroupId = getString(formData, "rota_group_id");
  const weeksAhead = Number(getString(formData, "weeks_ahead") || "4");

  if (!rotaGroupId) {
    return;
  }

  const firstWeek = getMondayDateString();
  for (let weekIndex = 0; weekIndex < weeksAhead; weekIndex += 1) {
    const weekStart = addDays(firstWeek, weekIndex * 7);
    const rotaWeek = await ensureRotaWeek(rotaGroupId, weekStart);
    await ensureWeekShifts(rotaGroupId, rotaWeek.id, weekStart, "manual");
  }

  await runAudit(async () => {
    await logAuditEvent({
      action: "rota.future_weeks_generated",
      actorSession: adminSession,
      rotaGroupId,
      metadata: { firstWeek, weeksAhead },
    });
  });

  await runNotification(async () => {
    const [rotaGroup, shifts] = await Promise.all([
      getRotaGroupSummary(rotaGroupId),
      getUpcomingShiftNotifications(rotaGroupId, firstWeek),
    ]);
    await notifyRotaAssignmentsUpdated({ rotaGroup, shifts, label: "the next two weeks" });
  });

  revalidatePath(`/rotas/${rotaGroupId}`);
}

export async function autoAssignWeeksAheadForRota(formData: FormData) {
  const adminSession = await requireAdminSession();
  const rotaGroupId = getString(formData, "rota_group_id");
  const weeksAhead = Number(getString(formData, "weeks_ahead") || "4");

  if (!rotaGroupId) {
    return;
  }

  const firstWeek = getMondayDateString();
  for (let weekIndex = 0; weekIndex < weeksAhead; weekIndex += 1) {
    const weekStart = addDays(firstWeek, weekIndex * 7);
    await autoAssignWeek(rotaGroupId, weekStart);
  }

  await runAudit(async () => {
    await logAuditEvent({
      action: "rota.future_weeks_auto_assigned",
      actorSession: adminSession,
      rotaGroupId,
      metadata: { firstWeek, weeksAhead },
    });
  });

  await runNotification(async () => {
    const [rotaGroup, shifts] = await Promise.all([
      getRotaGroupSummary(rotaGroupId),
      getUpcomingShiftNotifications(rotaGroupId, firstWeek),
    ]);
    await notifyRotaAssignmentsUpdated({ rotaGroup, shifts, label: "the next two weeks" });
  });

  revalidatePath(`/rotas/${rotaGroupId}`);
  revalidatePath("/");
  revalidatePath("/my-shifts");
}

export async function offerShiftForCover(formData: FormData) {
  const session = await getActiveCrewSession();
  const supabase = await createClient();
  const shiftId = getString(formData, "shift_id");
  const membershipId = getString(formData, "membership_id");
  const rotaGroupId = getString(formData, "rota_group_id");

  if (!shiftId || !membershipId || !rotaGroupId) {
    return;
  }

  if (!session || (session.membershipId !== membershipId && !isAdminRole(session.role))) {
    throw new Error("Shift access denied");
  }

  const { data: existing } = await supabase
    .from("shift_requests")
    .select("id")
    .eq("shift_id", shiftId)
    .eq("requester_membership_id", membershipId)
    .eq("status", "open")
    .maybeSingle();

  if (!existing) {
    const { data: createdRequest, error } = await supabase.from("shift_requests").insert({
      shift_id: shiftId,
      requester_membership_id: membershipId,
      request_type: "open_cover",
      status: "open",
    }).select("id").single();

    if (error || !createdRequest) throw new Error(error?.message || "Could not create cover request");

    await runAudit(async () => {
      await logAuditEvent({
        action: "cover.request_opened",
        actorSession: session,
        rotaGroupId,
        membershipId,
        shiftId,
        shiftRequestId: createdRequest.id,
      });
    });

    await runNotification(async () => {
      const [rotaGroup, shift, requester] = await Promise.all([
        getRotaGroupSummary(rotaGroupId),
        getShiftNotificationDetails(shiftId),
        getPersonSummaryForMembership(membershipId),
      ]);
      if (!shift) {
        return;
      }
      await notifyCoverRequestOpened({ rotaGroup, requester, shift });
    });
  }

  revalidatePath(`/rotas/${rotaGroupId}`);
  revalidatePath("/my-shifts");
  revalidatePath("/calendar");
}

export async function acceptOpenCoverRequest(formData: FormData) {
  const session = await getActiveCrewSession();
  const supabase = await createClient();
  const requestId = getString(formData, "request_id");
  const volunteerMembershipId = getString(formData, "volunteer_membership_id");
  const rotaGroupId = getString(formData, "rota_group_id");

  if (!requestId || !volunteerMembershipId || !rotaGroupId) {
    return;
  }

  if (!session || (session.membershipId !== volunteerMembershipId && !isAdminRole(session.role))) {
    throw new Error("Shift access denied");
  }

  const { data: request, error: requestError } = await supabase
    .from("shift_requests")
    .select("id, shift_id, requester_membership_id, status")
    .eq("id", requestId)
    .maybeSingle();

  if (requestError || !request || request.status !== "open") {
    return;
  }

  const { error: requestUpdateError } = await supabase
    .from("shift_requests")
    .update({ volunteer_membership_id: volunteerMembershipId, status: "accepted" })
    .eq("id", requestId);

  if (requestUpdateError) throw new Error(requestUpdateError.message);

  const { error: shiftUpdateError } = await supabase
    .from("shifts")
    .update({
      primary_membership_id: volunteerMembershipId,
      status: "assigned",
      assignment_method: "swap",
    })
    .eq("id", request.shift_id);

  if (shiftUpdateError) throw new Error(shiftUpdateError.message);

  await runAudit(async () => {
    await logAuditEvent({
      action: "cover.request_accepted",
      actorSession: session,
      rotaGroupId,
      membershipId: volunteerMembershipId,
      shiftId: request.shift_id,
      shiftRequestId: requestId,
      metadata: { requesterMembershipId: request.requester_membership_id },
    });
  });

  await runNotification(async () => {
    const [rotaGroup, shift, requester, volunteer] = await Promise.all([
      getRotaGroupSummary(rotaGroupId),
      getShiftNotificationDetails(request.shift_id),
      getPersonSummaryForMembership(request.requester_membership_id),
      getPersonSummaryForMembership(volunteerMembershipId),
    ]);
    if (!shift) {
      return;
    }
    await notifyCoverRequestAccepted({ rotaGroup, requester, volunteer, shift });
  });

  revalidatePath("/my-shifts");
  revalidatePath(`/rotas/${rotaGroupId}`);
  revalidatePath("/calendar");
  revalidatePath("/");
}

export async function cancelOpenCoverRequest(formData: FormData) {
  const session = await getActiveCrewSession();
  const supabase = await createClient();
  const requestId = getString(formData, "request_id");
  const rotaGroupId = getString(formData, "rota_group_id");

  if (!requestId || !rotaGroupId) {
    return;
  }

  const { data: request, error: requestError } = await supabase
    .from("shift_requests")
    .select("id, shift_id, requester_membership_id, status")
    .eq("id", requestId)
    .maybeSingle();

  if (requestError || !request || request.status !== "open") {
    return;
  }

  if (!session || (session.membershipId !== request.requester_membership_id && !isAdminRole(session.role))) {
    throw new Error("Shift access denied");
  }

  const { error } = await supabase.from("shift_requests").update({ status: "cancelled" }).eq("id", requestId).eq("status", "open");
  if (error) throw new Error(error.message);

  await runAudit(async () => {
    await logAuditEvent({
      action: "cover.request_cancelled",
      actorSession: session,
      rotaGroupId,
      membershipId: request.requester_membership_id,
      shiftId: request.shift_id,
      shiftRequestId: requestId,
    });
  });

  await runNotification(async () => {
    const [rotaGroup, shift, requester] = await Promise.all([
      getRotaGroupSummary(rotaGroupId),
      getShiftNotificationDetails(request.shift_id),
      getPersonSummaryForMembership(request.requester_membership_id),
    ]);
    if (!shift) {
      return;
    }
    await notifyCoverRequestCancelled({ rotaGroup, requester, shift });
  });

  revalidatePath("/my-shifts");
  revalidatePath(`/rotas/${rotaGroupId}`);
  revalidatePath("/calendar");
}

export async function clearFutureRotaData(formData: FormData) {
  const adminSession = await requireAdminSession();
  const supabase = await createClient();
  const rotaGroupId = getString(formData, "rota_group_id");
  const startDate = getString(formData, "start_date") || getMondayDateString();

  if (!rotaGroupId) {
    redirectWithMessage("/admin", "error", "Rota group id is required.");
  }

  const { data: futureShifts, error: futureShiftsError } = await supabase
    .from("shifts")
    .select("id")
    .eq("rota_group_id", rotaGroupId)
    .gte("shift_date", startDate);

  if (futureShiftsError) {
    redirectWithMessage("/admin", "error", futureShiftsError.message);
  }

  const shiftIds = (futureShifts || []).map((shift) => shift.id);

  if (shiftIds.length > 0) {
    const { error: requestError } = await supabase.from("shift_requests").delete().in("shift_id", shiftIds);
    if (requestError) redirectWithMessage("/admin", "error", requestError.message);

    const { error: shiftsError } = await supabase.from("shifts").delete().in("id", shiftIds);
    if (shiftsError) redirectWithMessage("/admin", "error", shiftsError.message);
  }

  const { error: weeksError } = await supabase
    .from("rota_weeks")
    .delete()
    .eq("rota_group_id", rotaGroupId)
    .gte("week_start_date", startDate);

  if (weeksError) redirectWithMessage("/admin", "error", weeksError.message);

  await runAudit(async () => {
    await logAuditEvent({
      action: "rota.future_data_cleared",
      actorSession: adminSession,
      rotaGroupId,
      metadata: { startDate, shiftCount: shiftIds.length },
    });
  });

  revalidatePath("/");
  revalidatePath("/calendar");
  revalidatePath("/rotas");
  revalidatePath(`/rotas/${rotaGroupId}`);
  revalidatePath("/my-shifts");
  revalidatePath("/admin");
  redirectWithMessage("/admin", "success", "Future rota data cleared. Regenerate weeks when ready.");
}
export async function sendMagicLink(formData: FormData) {
  const supabase = await createClient();
  const email = getString(formData, "email");

  if (!email) {
    throw new Error("Email is required");
  }

  const headerStore = await headers();
  const origin = headerStore.get("origin") || process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
  const redirectTo = `${origin}/auth/callback?next=/login`;

  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: redirectTo,
    },
  });

  if (error) {
    const message = error.message?.toLowerCase().includes("rate")
      ? "Too many email attempts. Wait a few minutes, then try again."
      : error.message;
    redirect(`/login?error=${encodeURIComponent(message)}&email=${encodeURIComponent(email)}`);
  }

  redirect(`/login?sent=1&email=${encodeURIComponent(email)}`);
}

export async function signInAsCrew(formData: FormData) {
  const membershipId = getString(formData, "membership_id");
  if (!membershipId) {
    throw new Error("Select a crew account");
  }

  await ensureMembershipExists(membershipId);
  await maybeLinkAuthenticatedUserToMembership(membershipId);

  const cookieStore = await cookies();
  cookieStore.set("rnli_membership_id", membershipId, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });

  revalidatePath("/");
  redirect("/");
}

export async function signOutCrew() {
  const supabase = await createClient();
  await supabase.auth.signOut();

  const cookieStore = await cookies();
  cookieStore.set("rnli_membership_id", "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });

  revalidatePath("/");
  redirect("/login");
}

export async function updateMyProfile(formData: FormData) {
  const session = await getActiveCrewSession();
  const supabase = await createClient();
  const personId = getString(formData, "person_id");
  const firstName = getString(formData, "first_name");
  const lastName = getString(formData, "last_name");
  const mobile = getOptionalString(formData, "mobile");
  const email = normalizeEmail(getOptionalString(formData, "email"));

  if (!personId || !firstName || !lastName) {
    redirectWithMessage("/profile", "error", "First name and last name are required.");
  }

  if (!session || session.personId !== personId) {
    redirectWithMessage("/profile", "error", "Profile access denied.");
  }

  const { error } = await supabase
    .from("people")
    .update({ first_name: firstName, last_name: lastName, mobile, email })
    .eq("id", personId);

  if (error) {
    redirectWithMessage("/profile", "error", formatActionError(error, "Profile"));
  }

  await runAudit(async () => {
    await logAuditEvent({
      action: "profile.updated",
      actorSession: session,
      personId,
      metadata: { firstName, lastName, mobile, email },
    });
  });

  revalidatePath("/my-shifts");
  revalidatePath("/profile");
  revalidatePath("/crew");
  revalidatePath("/");
  redirectWithMessage("/profile", "success", "Profile updated.");
}

export async function updateCrewMember(formData: FormData) {
  const adminSession = await requireAdminSession();
  const supabase = await createClient();
  const personId = getString(formData, "person_id");
  const membershipId = getString(formData, "membership_id");
  const firstName = getString(formData, "first_name");
  const lastName = getString(formData, "last_name");
  const mobile = getOptionalString(formData, "mobile");
  const email = normalizeEmail(getOptionalString(formData, "email"));
  const role = getString(formData, "role") || "crew";
  const isActive = formData.get("is_active") === "on";

  if (!personId || !firstName || !lastName) {
    redirectWithMessage("/crew", "error", "First name and last name are required.");
  }

  const { error: personError } = await supabase
    .from("people")
    .update({ first_name: firstName, last_name: lastName, mobile, email, is_active: isActive })
    .eq("id", personId);

  if (personError) {
    redirectWithMessage("/crew", "error", formatActionError(personError, "Crew member"));
  }

  if (membershipId) {
    const { error: membershipError } = await supabase.from("rota_memberships").update({ role }).eq("id", membershipId);
    if (membershipError) {
      redirectWithMessage("/crew", "error", formatActionError(membershipError, "Crew member"));
    }
  }

  await runAudit(async () => {
    await logAuditEvent({
      action: "crew.member_updated",
      actorSession: adminSession,
      personId,
      membershipId: membershipId || null,
      metadata: { firstName, lastName, mobile, email, role, isActive },
    });
  });

  revalidatePath("/crew");
  revalidatePath("/admin");
  revalidatePath("/");
  redirectWithMessage("/crew", "success", `Saved ${firstName} ${lastName}.`);
}

export async function deleteCrewMember(formData: FormData) {
  await requireAdminSession();
  const supabase = await createClient();
  const personId = getString(formData, "person_id");
  const membershipId = getString(formData, "membership_id");

  if (!personId) {
    redirectWithMessage("/crew", "error", "Person id is required.");
  }

  if (membershipId) {
    const { error: membershipError } = await supabase.from("rota_memberships").delete().eq("id", membershipId).eq("person_id", personId);
    if (membershipError) redirectWithMessage("/crew", "error", membershipError.message);
  } else {
    const { error: membershipsError } = await supabase.from("rota_memberships").delete().eq("person_id", personId);
    if (membershipsError) redirectWithMessage("/crew", "error", membershipsError.message);
  }

  const { data: remainingMemberships, error: remainingError } = await supabase.from("rota_memberships").select("id").eq("person_id", personId);
  if (remainingError) redirectWithMessage("/crew", "error", remainingError.message);

  if (!remainingMemberships || remainingMemberships.length === 0) {
    await supabase.from("crew_unavailability").delete().eq("person_id", personId);
    const { error: personError } = await supabase.from("people").delete().eq("id", personId);
    if (personError) redirectWithMessage("/crew", "error", personError.message);
  }

  revalidatePath("/crew");
  revalidatePath("/admin");
  revalidatePath("/");
  redirectWithMessage("/crew", "success", "Crew member deleted.");
}






































