"use client";

import { useState, type ReactNode } from "react";
import {
  Activity,
  ArrowRight,
  Bot,
  CheckCircle2,
  CircleDot,
  GitPullRequest,
  GitBranch,
  LayoutDashboard,
  MessageSquare,
  Send,
  ShieldCheck,
  Sparkles,
  Tag,
} from "lucide-react";

const suggestions = [
  "Ringkas issue yang terbuka",
  "Tinjau antrean pull request",
  "Apakah repo siap dirilis?",
];

const fixtureResponses: Record<string, string> = {
  "Ringkas issue yang terbuka":
    "Ada 3 issue terbuka pada fixture demo. Dua berlabel enhancement dan satu berlabel bug. Issue bug terakhir diperbarui 2 hari lalu dan sebaiknya ditriase sebelum release berikutnya.",
  "Tinjau antrean pull request":
    "Ada 2 pull request terbuka. Satu sudah siap direview dan menyentuh dokumentasi. Satu lagi masih draft serta menyentuh autentikasi, sehingga perlu pemeriksaan keamanan lebih dulu.",
  "Apakah repo siap dirilis?":
    "Fixture demo terlihat hampir siap dirilis. CI hijau, changelog memiliki entri terbaru, dan tidak ada issue berlabel blocker. Maintainer tetap perlu meninjau pull request autentikasi sebelum membuat release.",
};

function answerFor(input: string): string {
  const normalized = input.toLowerCase();
  if (normalized.includes("issue")) return fixtureResponses[suggestions[0]];
  if (normalized.includes("pull") || normalized.includes("pr")) return fixtureResponses[suggestions[1]];
  if (normalized.includes("rilis") || normalized.includes("release")) return fixtureResponses[suggestions[2]];
  return "Ini adalah Demo Mode. Saya hanya memakai data fixture lokal, jadi tidak mengakses Supabase, GitHub, model AI, atau sandbox. Coba salah satu pertanyaan maintainer di bawah ini.";
}

export default function DemoClient() {
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState([
    {
      role: "assistant",
      text: "Selamat datang di Demo Mode SaaSchet. Pilih pertanyaan untuk melihat contoh workflow maintainer OSS.",
    },
  ]);

  function sendMessage(text = input) {
    const value = text.trim();
    if (!value) return;
    setMessages((current) => [
      ...current,
      { role: "user", text: value },
      { role: "assistant", text: answerFor(value) },
    ]);
    setInput("");
  }

  return (
    <main className="min-h-screen bg-[#f7f8fc] text-slate-950">
      <div className="mx-auto flex min-h-screen max-w-[1440px] flex-col lg:flex-row">
        <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white p-5 lg:block">
          <div className="mb-10 flex items-center gap-2 font-semibold">
            <div className="grid size-8 place-items-center rounded-xl bg-violet-600 text-white">
              <Sparkles className="size-4" />
            </div>
            Celiuz AI
          </div>
          <p className="mb-4 text-[11px] font-semibold uppercase tracking-[0.16em] text-violet-600">Demo workspace</p>
          <nav className="space-y-1 text-sm">
            <div className="flex items-center gap-3 rounded-xl bg-violet-50 px-3 py-2.5 font-medium text-violet-700"><LayoutDashboard className="size-4" /> Overview</div>
            <div className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-slate-500"><MessageSquare className="size-4" /> AI Agent</div>
            <div className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-slate-500"><GitPullRequest className="size-4" /> Pull requests</div>
            <div className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-slate-500"><CircleDot className="size-4" /> Issues</div>
          </nav>
          <div className="mt-auto pt-20">
            <div className="rounded-2xl border border-violet-100 bg-violet-50 p-4 text-xs text-violet-800">
              <ShieldCheck className="mb-2 size-4" />
              No credentials are used in this demo.
            </div>
          </div>
        </aside>

        <section className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center justify-between border-b border-slate-200 bg-white px-5 py-4 sm:px-8">
            <div>
              <p className="text-xs font-medium text-slate-500">Maintainer workspace</p>
              <h1 className="text-lg font-semibold">OSS overview</h1>
            </div>
            <div className="flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800">
              <Activity className="size-3.5" /> Demo Mode
            </div>
          </header>

          <div className="flex-1 space-y-6 overflow-y-auto p-5 sm:p-8">
            <div className="rounded-3xl bg-gradient-to-br from-violet-600 to-indigo-700 p-6 text-white shadow-lg shadow-violet-200 sm:p-8">
              <div className="max-w-2xl">
                <p className="mb-3 text-sm font-medium text-violet-100">Celiuz AI · maintainer preview</p>
                <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">Review your OSS project with one focused workspace.</h2>
                <p className="mt-3 text-sm leading-6 text-violet-100">Explore issue triage, pull-request review, and release readiness using local fixture data. This preview never calls an external service.</p>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Metric icon={<CircleDot className="size-4" />} label="Open issues" value="3" detail="1 needs triage" />
              <Metric icon={<GitPullRequest className="size-4" />} label="Open PRs" value="2" detail="1 ready to review" />
              <Metric icon={<CheckCircle2 className="size-4" />} label="CI status" value="Passing" detail="Last run 8 min ago" />
              <Metric icon={<Tag className="size-4" />} label="Latest release" value="v0.2.0" detail="Published this month" />
            </div>

            <div className="grid gap-6 xl:grid-cols-[1fr_1.15fr]">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="mb-5 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-medium text-slate-500">Connected fixture</p>
                    <h3 className="mt-1 font-semibold">BangDills / saaschet</h3>
                  </div>
                  <GitBranch className="size-5 text-slate-400" />
                </div>
                <div className="space-y-3 text-sm">
                  <InfoRow label="Visibility" value="Public" />
                  <InfoRow label="License" value="MIT" />
                  <InfoRow label="Runtime" value="Next.js · Node 20" />
                  <InfoRow label="Mode" value="Fixture data only" />
                </div>
                <div className="mt-5 flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2.5 text-xs text-emerald-700"><CheckCircle2 className="size-4" /> Safe to explore without configuration</div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="mb-4 flex items-center gap-2"><Bot className="size-5 text-violet-600" /><h3 className="font-semibold">Maintainer Assistant</h3></div>
                <div className="mb-4 max-h-64 space-y-3 overflow-y-auto rounded-xl bg-slate-50 p-3">
                  {messages.map((message, index) => (
                    <div key={`${message.role}-${index}`} className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}>
                      <div className={`max-w-[90%] rounded-2xl px-3 py-2 text-sm leading-5 ${message.role === "user" ? "bg-violet-600 text-white" : "bg-white text-slate-700 shadow-sm"}`}>{message.text}</div>
                    </div>
                  ))}
                </div>
                <div className="mb-3 flex flex-wrap gap-2">
                  {suggestions.map((suggestion) => <button key={suggestion} type="button" onClick={() => sendMessage(suggestion)} className="rounded-full border border-violet-200 px-3 py-1.5 text-xs text-violet-700 transition hover:bg-violet-50">{suggestion}</button>)}
                </div>
                <form onSubmit={(event) => { event.preventDefault(); sendMessage(); }} className="flex gap-2">
                  <input value={input} onChange={(event) => setInput(event.target.value)} placeholder="Tanya tentang fixture OSS..." className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-100" />
                  <button type="submit" aria-label="Send message" className="grid size-11 shrink-0 place-items-center rounded-xl bg-violet-600 text-white transition hover:bg-violet-700"><Send className="size-4" /></button>
                </form>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-slate-300 bg-white/70 px-5 py-4 text-sm text-slate-600">
              <span>Want the full workspace? Configure Supabase and provider keys in your self-hosted installation.</span>
              <a href="https://github.com/BangDills/saaschet" className="inline-flex items-center gap-1 font-medium text-violet-700 hover:text-violet-900">View source <ArrowRight className="size-4" /></a>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

function Metric({ icon, label, value, detail }: { icon: ReactNode; label: string; value: string; detail: string }) {
  return <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="mb-4 flex items-center justify-between text-violet-600">{icon}<span className="text-xs text-slate-400">fixture</span></div><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-xl font-semibold">{value}</p><p className="mt-1 text-xs text-slate-500">{detail}</p></div>;
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return <div className="flex items-center justify-between border-b border-slate-100 pb-2 last:border-0 last:pb-0"><span className="text-slate-500">{label}</span><span className="font-medium text-slate-800">{value}</span></div>;
}
