import { useState } from "react";
import { api } from "../api";

export function BriefingSignup() {
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setMsg(null);
        try {
          setMsg((await api.subscribe(email)).message);
        } catch (err) {
          setMsg(err instanceof Error ? err.message : "Subscription failed");
        } finally {
          setBusy(false);
        }
      }}
    >
      <h3 className="text-sm font-semibold text-slate-200">Email me when NH48 turns high-risk</h3>
      <div className="flex gap-2">
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-slate-100 outline-none focus:border-sky-500"
        />
        <button disabled={busy} className="rounded-lg bg-slate-700 px-3 py-1.5 text-sm text-slate-100 hover:bg-slate-600 disabled:opacity-50">
          Subscribe
        </button>
      </div>
      {msg && <p className="text-xs text-slate-400">{msg}</p>}
    </form>
  );
}
