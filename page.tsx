import { createClient } from "@/lib/supabase/server";

export default async function Home() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <div className="mx-auto max-w-5xl px-6 py-12">
        <h1 className="text-3xl font-bold">RNLI Night Rota Tool</h1>
        <p className="mt-3 text-lg text-slate-600">
          Supabase is connected.
        </p>

        <div className="mt-6 rounded-lg border border-slate-300 bg-white p-4">
          <p className="font-medium">Logged in user</p>
          <p className="mt-2 text-sm text-slate-600">
            {user ? user.email : "Not signed in"}
          </p>
        </div>
      </div>
    </main>
  );
}