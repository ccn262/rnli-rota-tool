import { NextResponse } from "next/server";
import { autoLinkAuthUserIfUnique } from "@/lib/auth-link";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = searchParams.get("next") || "/";

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);

    if (error) {
      return NextResponse.redirect(`${origin}/login?error=${encodeURIComponent(error.message)}`);
    }

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      await autoLinkAuthUserIfUnique(supabase, { id: user.id, email: user.email });
    }
  }

  return NextResponse.redirect(`${origin}${next}`);
}
