import { createClient } from "@/lib/supabase/server";

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;
type AuthUser = { id: string; email?: string | null };

function isMissingAuthUserIdColumnError(error: { message?: string } | null | undefined) {
  const message = error?.message?.toLowerCase() || "";
  return message.includes("auth_user_id") && message.includes("column");
}

export async function getLinkedPersonIdsForAuthUser(supabase: SupabaseServerClient, userId: string) {
  const { data, error } = await supabase
    .from("people")
    .select("id")
    .eq("auth_user_id", userId)
    .eq("is_active", true);

  if (isMissingAuthUserIdColumnError(error)) {
    return [];
  }

  if (error) {
    throw new Error(error.message);
  }

  return (data || []).map((person) => person.id);
}

export async function getEmailMatchedPersonIdsForAuthUser(supabase: SupabaseServerClient, email?: string | null) {
  if (!email) {
    return [];
  }

  const { data, error } = await supabase
    .from("people")
    .select("id")
    .ilike("email", email)
    .eq("is_active", true);

  if (error) {
    throw new Error(error.message);
  }

  return (data || []).map((person) => person.id);
}

export async function resolveAuthPersonIds(supabase: SupabaseServerClient, user: AuthUser) {
  const linkedIds = await getLinkedPersonIdsForAuthUser(supabase, user.id);
  if (linkedIds.length > 0) {
    return linkedIds;
  }

  return getEmailMatchedPersonIdsForAuthUser(supabase, user.email);
}

export async function tryLinkAuthUserToPersonId(supabase: SupabaseServerClient, userId: string, personId: string) {
  const { error } = await supabase
    .from("people")
    .update({ auth_user_id: userId })
    .eq("id", personId)
    .or(`auth_user_id.is.null,auth_user_id.eq.${userId}`);

  if (isMissingAuthUserIdColumnError(error)) {
    return false;
  }

  if (error) {
    throw new Error(error.message);
  }

  return true;
}

export async function autoLinkAuthUserIfUnique(supabase: SupabaseServerClient, user: AuthUser) {
  const linkedIds = await getLinkedPersonIdsForAuthUser(supabase, user.id);
  if (linkedIds.length > 0) {
    return true;
  }

  const matchedIds = await getEmailMatchedPersonIdsForAuthUser(supabase, user.email);
  if (matchedIds.length !== 1) {
    return false;
  }

  return tryLinkAuthUserToPersonId(supabase, user.id, matchedIds[0]);
}
