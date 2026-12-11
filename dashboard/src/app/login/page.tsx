import { Suspense } from "react";
import { login } from "./actions";

async function Form({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" && sp.next.startsWith("/") ? sp.next : "/";
  const wrong = sp.e === "1";
  return (
    <form action={login} className="mt-6 flex flex-col gap-3">
      <input type="hidden" name="next" value={next} />
      <input
        type="password"
        name="password"
        autoFocus
        required
        placeholder="Password"
        aria-label="Password"
        className="h-11 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3.5 text-[14px] text-[var(--ink)] outline-none transition-colors placeholder:text-[#a3a3a9] hover:border-[var(--hover-line,rgba(12,12,13,.2))] focus:border-[var(--ink)] focus:ring-1 focus:ring-[var(--ink)]"
      />
      {wrong && <p role="alert" className="text-[13px] leading-[18px] text-[var(--danger,#b42318)]">Wrong password.</p>}
      <button className="h-11 rounded-full bg-[var(--accent)] px-4 text-[14px] font-semibold text-[var(--accent-ink)] shadow-[inset_0_0_0_1px_rgba(12,12,13,0.08)] transition hover:brightness-95">Enter</button>
    </form>
  );
}

export default function LoginPage(props: PageProps<"/login">) {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <div className="w-full max-w-sm rounded-[var(--panel-radius)] border border-[var(--line)] bg-[var(--surface)] p-6 lg:p-8">
        <h1 className="text-[20px] font-semibold leading-[26px] tracking-[-0.015em] text-[var(--ink)]">Sign in</h1>
        <p className="mt-1 text-[14px] leading-[22px] text-[var(--muted)]">Reverse-engineer an ad. Remake it for your brand.</p>
        <Suspense>
          <Form searchParams={props.searchParams} />
        </Suspense>
      </div>
    </main>
  );
}
