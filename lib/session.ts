import { cookies } from "next/headers";
import { resolveAuthPersonIds } from "@/lib/auth-link";
import { createClient } from "@/lib/supabase/server";

export const CREW_SESSION_COOKIE = "rnli_membership_id";

type SessionRecord = {
  id: string;
  role: string | null;
  rota_group_id: string;
  person_id: string;
  people:
    | {
        first_name: string | null;
        last_name: string | null;
        email: string | null;
        mobile: string | null;
      }
    | {
        first_name: string | null;
        last_name: string | null;
        email: string | null;
        mobile: string | null;
      }[]
    | null;
  rota_groups:
    | {
        id: string;
        name: string;
      }
    | {
        id: string;
        name: string;
      }[]
    | null;
};

export type ActiveCrewSession = {
  membershipId: string;
  role: string | null;
  rotaGroupId: string;
  personId: string;
  person: {
    first_name: string | null;
    last_name: string | null;
    email: string | null;
    mobile: string | null;
  } | null;
  rotaGroup: {
    id: string;
    name: string;
  } | null;
} | null;

function unwrapJoin<T>(value: T | T[] | null | undefined) {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

function toSession(record: SessionRecord): NonNullable<ActiveCrewSession> {
  return {
    membershipId: record.id,
    role: record.role,
    rotaGroupId: record.rota_group_id,
    personId: record.person_id,
    person: unwrapJoin(record.people),
    rotaGroup: unwrapJoin(record.rota_groups),
  };
}

export function isAdminRole(role?: string | null) {
  return ["admin", "owner", "coordinator", "manager"].includes((role || "").toLowerCase());
}

async function getMembershipById(membershipId: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("rota_memberships")
    .select(`
      id,
      role,
      rota_group_id,
      person_id,
      people:person_id (
        first_name,
        last_name,
        email,
        mobile
      ),
      rota_groups:rota_group_id (
        id,
        name
      )
    `)
    .eq("id", membershipId)
    .maybeSingle();

  return (data as SessionRecord | null) ?? null;
}

export async function getAuthCrewMemberships(): Promise<NonNullable<ActiveCrewSession>[]> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return [];
  }

  const personIds = await resolveAuthPersonIds(supabase, { id: user.id, email: user.email });
  if (personIds.length === 0) {
    return [];
  }

  const { data: memberships } = await supabase
    .from("rota_memberships")
    .select(`
      id,
      role,
      rota_group_id,
      person_id,
      people:person_id (
        first_name,
        last_name,
        email,
        mobile
      ),
      rota_groups:rota_group_id (
        id,
        name
      )
    `)
    .in("person_id", personIds)
    .order("created_at", { ascending: true });

  return ((memberships as SessionRecord[] | null) || []).map(toSession);
}

export async function getActiveCrewSession(): Promise<ActiveCrewSession> {
  const cookieStore = await cookies();
  const membershipId = cookieStore.get(CREW_SESSION_COOKIE)?.value;

  if (membershipId) {
    const record = await getMembershipById(membershipId);
    if (record) {
      return toSession(record);
    }
  }

  const authMemberships = await getAuthCrewMemberships();
  if (authMemberships.length === 1) {
    return authMemberships[0];
  }

  return null;
}
