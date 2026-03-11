export type RotaGroup = {
  id: string;
  name: string;
  description: string | null;
};

export type Shift = {
  id: string;
  shift_date: string;
  weekday_name: string | null;
  start_time: string | null;
  end_time: string | null;
  status: string | null;
  primary_membership_id: string | null;
  rota_memberships: {
    id: string;
    people: {
      first_name: string;
      last_name: string;
    } | null;
  } | null;
};