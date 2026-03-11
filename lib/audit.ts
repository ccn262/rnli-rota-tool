import type { ActiveCrewSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

type AuditInput = {
  action: string;
  actorSession?: NonNullable<ActiveCrewSession> | null;
  rotaGroupId?: string | null;
  personId?: string | null;
  membershipId?: string | null;
  shiftId?: string | null;
  shiftRequestId?: string | null;
  metadata?: Record<string, unknown>;
};

function isMissingAuditTableError(error: { message?: string } | null | undefined) {
  const message = error?.message?.toLowerCase() || "";
  return message.includes("audit_logs") && (message.includes("does not exist") || message.includes("relation") || message.includes("schema cache"));
}

export async function logAuditEvent(input: AuditInput) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const payload = {
    action: input.action,
    actor_membership_id: input.actorSession?.membershipId || null,
    actor_person_id: input.actorSession?.personId || null,
    actor_role: input.actorSession?.role || null,
    actor_auth_user_id: user?.id || null,
    rota_group_id: input.rotaGroupId || input.actorSession?.rotaGroupId || null,
    person_id: input.personId || null,
    membership_id: input.membershipId || null,
    shift_id: input.shiftId || null,
    shift_request_id: input.shiftRequestId || null,
    metadata: input.metadata || {},
  };

  const { error } = await supabase.from("audit_logs").insert(payload);

  if (isMissingAuditTableError(error)) {
    return false;
  }

  if (error) {
    throw new Error(error.message);
  }

  return true;
}

export async function loadRecentAuditEvents(limit = 12) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("audit_logs")
    .select(`
      id,
      action,
      actor_role,
      metadata,
      created_at,
      actor_people:actor_person_id (
        first_name,
        last_name
      ),
      rota_groups:rota_group_id (
        name
      )
    `)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (isMissingAuditTableError(error)) {
    return [];
  }

  if (error) {
    throw new Error(error.message);
  }

  return data || [];
}
