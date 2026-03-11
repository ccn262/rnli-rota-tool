const RESEND_API_URL = "https://api.resend.com/emails";
const NOTIFICATION_LOOKAHEAD_DAYS = 14;

type RotaGroupSummary = {
  id: string;
  name: string;
};

type PersonSummary = {
  first_name: string | null;
  last_name: string | null;
  email: string | null;
};

type ShiftNotificationSummary = {
  id: string;
  shift_date: string;
  weekday_name: string | null;
  start_time: string | null;
  end_time: string | null;
  status?: string | null;
  primary_membership_id?: string | null;
};

type RecipientPerson = PersonSummary & {
  is_active: boolean | null;
};

function getBaseUrl() {
  return process.env.NEXT_PUBLIC_SITE_URL || process.env.APP_BASE_URL || "http://localhost:3000";
}

function getFromEmail() {
  return process.env.NOTIFICATION_FROM_EMAIL || "RNLI Night Cover <onboarding@resend.dev>";
}

function notificationsEnabled() {
  return Boolean(process.env.RESEND_API_KEY && getFromEmail());
}

function fullName(person?: PersonSummary | null) {
  if (!person) return "Crew member";
  return [person.first_name, person.last_name].filter(Boolean).join(" ") || "Crew member";
}

function formatDate(date: string) {
  return new Date(`${date}T00:00:00`).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function formatShiftLine(shift: ShiftNotificationSummary) {
  return `${shift.weekday_name || "Night shift"} · ${formatDate(shift.shift_date)} · ${shift.start_time || "19:00"}-${shift.end_time || "07:00"}`;
}

async function sendEmail(to: string[], subject: string, html: string) {
  if (!notificationsEnabled() || to.length === 0) {
    return false;
  }

  const response = await fetch(RESEND_API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: getFromEmail(),
      to,
      subject,
      html,
      reply_to: process.env.NOTIFICATION_REPLY_TO || undefined,
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Notification send failed: ${text}`);
  }

  return true;
}

async function getRotaRecipients(rotaGroupId: string) {
  const { createClient } = await import("@/lib/supabase/server");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("rota_memberships")
    .select(`
      id,
      people:person_id (
        first_name,
        last_name,
        email,
        is_active
      )
    `)
    .eq("rota_group_id", rotaGroupId);

  if (error) {
    throw new Error(error.message);
  }

  return ((data || [])
    .map((membership) => Array.isArray(membership.people) ? membership.people[0] : membership.people)
    .filter((person) => !!person && person.is_active !== false && !!person.email) as RecipientPerson[])
    .map((person) => ({
      name: fullName(person),
      email: person.email as string,
    }));
}

function uniqueEmails(recipients: { email: string }[]) {
  return [...new Set(recipients.map((recipient) => recipient.email))];
}

export async function notifyCoverRequestOpened(input: {
  rotaGroup: RotaGroupSummary;
  requester: PersonSummary | null;
  shift: ShiftNotificationSummary;
}) {
  const recipients = await getRotaRecipients(input.rotaGroup.id);
  const to = uniqueEmails(recipients);
  const subject = `${input.rotaGroup.name}: cover requested for ${input.shift.weekday_name || "night shift"}`;
  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #0f172a;">
      <h2 style="margin-bottom: 8px;">Open cover request</h2>
      <p><strong>${fullName(input.requester)}</strong> has offered a shift for cover on <strong>${input.rotaGroup.name}</strong>.</p>
      <p>${formatShiftLine(input.shift)}</p>
      <p><a href="${getBaseUrl()}" style="color: #ea580c;">Open the dashboard</a> to view or accept the request.</p>
    </div>
  `;

  return sendEmail(to, subject, html);
}

export async function notifyCoverRequestAccepted(input: {
  rotaGroup: RotaGroupSummary;
  requester: PersonSummary | null;
  volunteer: PersonSummary | null;
  shift: ShiftNotificationSummary;
}) {
  const recipients = await getRotaRecipients(input.rotaGroup.id);
  const to = uniqueEmails(recipients);
  const subject = `${input.rotaGroup.name}: cover accepted for ${input.shift.weekday_name || "night shift"}`;
  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #0f172a;">
      <h2 style="margin-bottom: 8px;">Cover accepted</h2>
      <p><strong>${fullName(input.volunteer)}</strong> has accepted cover from <strong>${fullName(input.requester)}</strong>.</p>
      <p>${formatShiftLine(input.shift)}</p>
      <p><a href="${getBaseUrl()}/calendar" style="color: #ea580c;">Open the calendar</a> to view the updated cover board.</p>
    </div>
  `;

  return sendEmail(to, subject, html);
}

export async function notifyCoverRequestCancelled(input: {
  rotaGroup: RotaGroupSummary;
  requester: PersonSummary | null;
  shift: ShiftNotificationSummary;
}) {
  const recipients = await getRotaRecipients(input.rotaGroup.id);
  const to = uniqueEmails(recipients);
  const subject = `${input.rotaGroup.name}: cover request cancelled`;
  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #0f172a;">
      <h2 style="margin-bottom: 8px;">Cover request cancelled</h2>
      <p><strong>${fullName(input.requester)}</strong> has cancelled an open cover request.</p>
      <p>${formatShiftLine(input.shift)}</p>
      <p><a href="${getBaseUrl()}/calendar" style="color: #ea580c;">Open the calendar</a> to view the current rota.</p>
    </div>
  `;

  return sendEmail(to, subject, html);
}

export async function notifyRotaAssignmentsUpdated(input: {
  rotaGroup: RotaGroupSummary;
  shifts: ShiftNotificationSummary[];
  label: string;
}) {
  const recipients = await getRotaRecipients(input.rotaGroup.id);
  const to = uniqueEmails(recipients);
  if (input.shifts.length === 0) {
    return false;
  }

  const sorted = [...input.shifts].sort((a, b) => a.shift_date.localeCompare(b.shift_date));
  const lines = sorted
    .slice(0, 8)
    .map((shift) => `<li>${formatShiftLine(shift)}</li>`)
    .join("");
  const extra = sorted.length > 8 ? `<p>Plus ${sorted.length - 8} more updated shifts.</p>` : "";

  const subject = `${input.rotaGroup.name}: rota updated for ${input.label}`;
  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #0f172a;">
      <h2 style="margin-bottom: 8px;">Rota updated</h2>
      <p>The rota for <strong>${input.rotaGroup.name}</strong> has been updated for <strong>${input.label}</strong>.</p>
      <ul>${lines}</ul>
      ${extra}
      <p><a href="${getBaseUrl()}/calendar" style="color: #ea580c;">Open the calendar</a> or <a href="${getBaseUrl()}/my-shifts" style="color: #ea580c;">check My Shifts</a>.</p>
    </div>
  `;

  return sendEmail(to, subject, html);
}

export function shouldNotifyUpcomingShift(shiftDate: string) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(`${shiftDate}T00:00:00`);
  const diffDays = Math.floor((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  return diffDays >= 0 && diffDays <= NOTIFICATION_LOOKAHEAD_DAYS;
}
