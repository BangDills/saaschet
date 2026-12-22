"use client";

import { useState, type FormEvent } from "react";
import {
  Activity,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  CircleDot,
  Clock3,
  FileText,
  GitBranch,
  GitPullRequest,
  History,
  LayoutDashboard,
  MessageSquare,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { CeliuzLogo } from "@/components/celiuz-logo";
import { cn } from "@/lib/utils";

type Message = {
  role: "assistant" | "user";
  text: string;
};

type QueueView = "overview" | "issues" | "pulls";
type Workflow = "triage" | "review" | "release";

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

const queueItems = {
  issues: [
    { number: "#42", title: "Add export for maintainer reports", meta: "enhancement · diperbarui 2 jam lalu" },
    { number: "#39", title: "Handle missing provider configuration", meta: "bug · diperbarui 2 hari lalu" },
    { number: "#35", title: "Document self-hosted deployment", meta: "enhancement · diperbarui 5 hari lalu" },
  ],
  pulls: [
    { number: "#31", title: "docs: improve installation guide", meta: "siap direview · 2 file berubah" },
    { number: "#28", title: "feat: add auth recovery flow", meta: "draft · 8 file berubah" },
  ],
};

export default function DemoClient() {
  const [input, setInput] = useState("");
  const [queueView, setQueueView] = useState<QueueView>("overview");
  const [activeWorkflow, setActiveWorkflow] = useState<Workflow | null>(null);
  const [messages, setMessages] = useState<Message[]>([
    {
      role: "assistant",
      text: "Selamat datang di Demo Mode. Pilih pertanyaan untuk melihat bagaimana Celiuz AI membantu maintainer OSS.",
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

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    sendMessage();
  }

  return (
    <main className="min-h-dvh bg-background text-foreground">
      <div className="flex min-h-dvh">
        <aside className="hidden w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar lg:flex">
          <div className="px-5 py-4">
            <div className="flex items-center gap-3 text-base font-semibold tracking-tight">
              <CeliuzLogo className="size-9" />
              <span>Celiuz AI</span>
            </div>
          </div>

          <div className="px-3 pb-3">
            <div className="flex items-center gap-2 rounded-lg border border-sidebar-border bg-background px-3 py-2 text-xs text-muted-foreground">
              <span className="size-1.5 rounded-full bg-foreground" />
              Demo workspace
            </div>
          </div>

          <nav className="flex flex-1 flex-col gap-0.5 px-3 py-2 text-[13px] font-medium">
            <SidebarItem active icon={LayoutDashboard} label="Overview" />
            <SidebarItem icon={MessageSquare} label="AI Agent" />
            <SidebarItem icon={GitPullRequest} label="Pull requests" />
            <SidebarItem icon={CircleDot} label="Issues" />
            <SidebarItem icon={History} label="Activity" />

            <div className="mt-auto border-t border-sidebar-border pt-4">
              <div className="rounded-lg border border-sidebar-border bg-background p-3 text-xs leading-5 text-muted-foreground">
                <ShieldCheck className="mb-2 size-4 text-foreground" />
                <p className="font-medium text-foreground">Safe preview</p>
                <p className="mt-1">Tidak ada kredensial atau provider yang dipakai.</p>
              </div>
            </div>
          </nav>

          <div className="border-t border-sidebar-border px-4 py-3 text-xs text-muted-foreground">
            <div className="flex items-center gap-2">
              <div className="grid size-7 place-items-center rounded-full bg-foreground text-[10px] font-semibold text-background">BD</div>
              <div className="min-w-0">
                <p className="truncate font-medium text-foreground">BangDills</p>
                <p className="truncate">OSS maintainer</p>
              </div>
            </div>
          </div>
        </aside>

        <section className="min-w-0 flex-1">
          <header className="flex h-16 items-center justify-between border-b border-border bg-background px-4 sm:px-6 lg:px-8">
            <div className="flex items-center gap-3">
              <CeliuzLogo className="size-7 lg:hidden" />
              <div>
                <p className="text-xs text-muted-foreground">Maintainer workspace</p>
                <h1 className="text-sm font-semibold sm:text-base">OSS overview</h1>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="hidden items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-medium text-muted-foreground sm:flex">
                <span className="size-1.5 rounded-full bg-foreground" />
                Fixture data
              </span>
              <a href="https://github.com/BangDills/saaschet" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-80">
                View source
                <ArrowUpRight className="size-3.5" />
              </a>
            </div>
          </header>

          <div className="mx-auto w-full max-w-[1440px] space-y-6 p-4 sm:p-6 lg:p-8">
            <section className="flex flex-col justify-between gap-5 border-b border-border pb-6 sm:flex-row sm:items-end">
              <div>
                <div className="mb-3 inline-flex items-center gap-2 text-xs font-medium text-muted-foreground">
                  <Sparkles className="size-3.5 text-foreground" />
                  Demo Mode · product tour
                </div>
                <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">Keep your open-source work moving.</h2>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Review repository health, triage issues, and prepare releases from one focused workspace. Semua data di halaman ini adalah fixture lokal.</p>
              </div>
              <div className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                <CheckCircle2 className="size-4 text-foreground" />
                Preview ready
              </div>
            </section>

            <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Metric icon={CircleDot} label="Open issues" value="3" detail="1 needs triage" />
              <Metric icon={GitPullRequest} label="Open pull requests" value="2" detail="1 ready to review" />
              <Metric icon={Activity} label="CI status" value="Passing" detail="Last run 8 min ago" />
              <Metric icon={Users} label="Contributors" value="12" detail="3 active this month" />
            </section>

            <section className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(360px,0.85fr)]">
              <div className="space-y-6">
                <div className="rounded-xl border border-border bg-card shadow-sm">
                  <div className="flex items-start justify-between gap-4 border-b border-border p-5 sm:p-6">
                    <div className="flex min-w-0 items-start gap-3">
                      <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-foreground text-background">
                        <GitBranch className="size-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs text-muted-foreground">Connected fixture</p>
                        <h3 className="mt-1 truncate text-base font-semibold">BangDills / saaschet</h3>
                        <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground"><span className="size-1.5 rounded-full bg-foreground" /> Public · MIT License</p>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-md border border-border px-2 py-1 text-[11px] font-medium text-muted-foreground">main</span>
                  </div>
                  <div className="grid divide-y border-b border-border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                    <RepoStat label="Runtime" value="Next.js 16" />
                    <RepoStat label="Latest release" value="v0.2.0" />
                    <RepoStat label="Last activity" value="8 min ago" />
                  </div>
                  <div className="flex items-center gap-2 px-5 py-4 text-xs text-muted-foreground sm:px-6"><ShieldCheck className="size-4 text-foreground" /> Read-only fixture. Tidak ada perubahan yang dikirim.</div>
                </div>

                <div className="rounded-xl border border-border bg-card shadow-sm">
                  <div className="flex flex-col gap-4 border-b border-border p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
                    <div>
                      <h3 className="font-semibold">Work queue</h3>
                      <p className="mt-1 text-xs text-muted-foreground">Contoh antrean maintainer dari repository fixture.</p>
                    </div>
                    <div className="flex rounded-lg border border-border p-0.5 text-xs font-medium">
                      <QueueTab active={queueView === "overview"} onClick={() => setQueueView("overview")}>Overview</QueueTab>
                      <QueueTab active={queueView === "issues"} onClick={() => setQueueView("issues")}>Issues</QueueTab>
                      <QueueTab active={queueView === "pulls"} onClick={() => setQueueView("pulls")}>PRs</QueueTab>
                    </div>
                  </div>
                  {queueView === "overview" ? (
                    <div className="grid divide-y sm:grid-cols-2 sm:divide-x sm:divide-y-0">
                      <QueueSummary icon={CircleDot} label="Issues" value="3 open" detail="1 needs triage" onClick={() => setQueueView("issues")} />
                      <QueueSummary icon={GitPullRequest} label="Pull requests" value="2 open" detail="1 ready to review" onClick={() => setQueueView("pulls")} />
                    </div>
                  ) : (
                    <div className="divide-y">
                      {queueItems[queueView].map((item) => <QueueRow key={item.number} number={item.number} title={item.title} meta={item.meta} />)}
                    </div>
                  )}
                </div>
              </div>

              <Assistant messages={messages} input={input} setInput={setInput} onSubmit={handleSubmit} onSuggestion={sendMessage} />
            </section>

            <section className="grid gap-3 md:grid-cols-3">
              <InsightCard icon={FileText} eyebrow="Release readiness" title="Almost ready to ship" detail="CI passing, changelog updated, no blocker label found." />
              <InsightCard icon={Clock3} eyebrow="Review focus" title="Auth PR needs attention" detail="Draft changes touch authentication and should be reviewed first." />
              <InsightCard icon={Search} eyebrow="Next action" title="Triage issue #39" detail="The latest bug report has enough context for a maintainer response." />
            </section>

            <WorkflowDemo activeWorkflow={activeWorkflow} onStart={setActiveWorkflow} />

            <footer className="flex flex-col gap-2 border-t border-border pt-5 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
              <span>Demo Mode is a product tour and does not show live repository state.</span>
              <span className="inline-flex items-center gap-1.5"><ShieldCheck className="size-3.5" /> No credentials used</span>
            </footer>
          </div>
        </section>
      </div>
    </main>
  );
}

function WorkflowDemo({ activeWorkflow, onStart }: { activeWorkflow: Workflow | null; onStart: (workflow: Workflow) => void }) {
  const workflows: Array<{ id: Workflow; label: string; detail: string; steps: string[] }> = [
    { id: "triage", label: "Triage issue", detail: "Kelompokkan laporan dan tentukan next action.", steps: ["Membaca issue terbuka", "Mengelompokkan label dan usia", "Menyusun rekomendasi maintainer"] },
    { id: "review", label: "Review PR queue", detail: "Temukan PR stale dan perubahan berisiko.", steps: ["Membaca pull request terbuka", "Menandai draft dan area sensitif", "Menyusun prioritas review"] },
    { id: "release", label: "Check release readiness", detail: "Periksa CI, changelog, dan blocker.", steps: ["Memeriksa status CI", "Membaca changelog dan versi", "Menyusun release recommendation"] },
  ];
  const selected = workflows.find((workflow) => workflow.id === activeWorkflow);
  return <section className="rounded-xl border border-border bg-card shadow-sm"><div className="border-b border-border p-5 sm:p-6"><div className="flex items-start justify-between gap-4"><div><div className="mb-2 inline-flex items-center gap-2 text-xs font-medium text-muted-foreground"><Activity className="size-3.5" /> Agent workflow preview</div><h3 className="font-semibold">See how a maintainer task moves forward</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">Pilih satu workflow untuk melihat urutan kerja Agent Mode. Semua langkah memakai fixture lokal.</p></div><span className="hidden rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground sm:inline-flex">Read-only</span></div></div><div className="grid gap-3 p-5 sm:grid-cols-3 sm:p-6">{workflows.map((workflow) => <button key={workflow.id} type="button" onClick={() => onStart(workflow.id)} className={cn("rounded-lg border p-4 text-left transition-colors", activeWorkflow === workflow.id ? "border-foreground bg-muted" : "border-border hover:bg-muted/60")}><span className="text-sm font-medium">{workflow.label}</span><span className="mt-1 block text-xs leading-5 text-muted-foreground">{workflow.detail}</span><span className="mt-4 inline-flex items-center gap-1 text-xs font-medium">{activeWorkflow === workflow.id ? "Running preview" : "Try workflow"}<ArrowUpRight className="size-3.5" /></span></button>)}</div>{selected && <div className="border-t border-border bg-muted/40 px-5 py-5 sm:px-6"><div className="mb-4 flex items-center justify-between"><p className="text-xs font-medium">{selected.label} · activity timeline</p><span className="text-[11px] text-muted-foreground">fixture run</span></div><div className="grid gap-3 sm:grid-cols-3">{selected.steps.map((step, index) => <div key={step} className="flex gap-3"><div className="flex flex-col items-center"><span className="grid size-6 place-items-center rounded-full bg-foreground text-[10px] font-semibold text-background">{index + 1}</span>{index < selected.steps.length - 1 && <span className="mt-1 h-full w-px bg-border sm:hidden" />}</div><div className="pb-2"><p className="text-xs font-medium">{step}</p><p className="mt-1 text-[11px] text-muted-foreground">Completed with local fixture data</p></div></div>)}</div></div>}</section>;
}

function SidebarItem({ icon: Icon, label, active = false }: { icon: typeof LayoutDashboard; label: string; active?: boolean }) {
  return <div className={cn("flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] transition-colors", active ? "bg-accent text-accent-foreground" : "text-sidebar-foreground hover:bg-muted")}><Icon className="size-[18px] shrink-0" />{label}</div>;
}

function Metric({ icon: Icon, label, value, detail }: { icon: typeof Activity; label: string; value: string; detail: string }) {
  return <div className="rounded-xl border border-border bg-card p-4 shadow-sm"><div className="mb-4 flex items-center justify-between"><Icon className="size-4 text-muted-foreground" /><span className="text-[11px] text-muted-foreground">fixture</span></div><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-xl font-semibold tracking-tight">{value}</p><p className="mt-1 text-xs text-muted-foreground">{detail}</p></div>;
}

function RepoStat({ label, value }: { label: string; value: string }) {
  return <div className="px-5 py-4 sm:px-6"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-sm font-medium">{value}</p></div>;
}

function QueueTab({ active, onClick, children }: { active: boolean; onClick: () => void; children: string }) {
  return <button type="button" onClick={onClick} className={cn("rounded-md px-2.5 py-1.5 transition-colors", active ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground")}>{children}</button>;
}

function QueueSummary({ icon: Icon, label, value, detail, onClick }: { icon: typeof CircleDot; label: string; value: string; detail: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="group flex items-center gap-3 p-5 text-left transition-colors hover:bg-muted/60 sm:p-6"><div className="grid size-9 shrink-0 place-items-center rounded-lg border border-border"><Icon className="size-4 text-muted-foreground" /></div><div className="min-w-0 flex-1"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-sm font-semibold">{value}</p><p className="mt-1 text-xs text-muted-foreground">{detail}</p></div><ArrowUpRight className="size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" /></button>;
}

function QueueRow({ number, title, meta }: { number: string; title: string; meta: string }) {
  return <div className="flex items-center gap-3 px-5 py-4 sm:px-6"><div className="grid size-8 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground"><CircleDot className="size-4" /></div><div className="min-w-0"><p className="truncate text-sm font-medium">{title}</p><p className="mt-1 text-xs text-muted-foreground">{number} · {meta}</p></div></div>;
}

function InsightCard({ icon: Icon, eyebrow, title, detail }: { icon: typeof FileText; eyebrow: string; title: string; detail: string }) {
  return <div className="rounded-xl border border-border bg-card p-5 shadow-sm"><Icon className="size-4 text-muted-foreground" /><p className="mt-5 text-xs text-muted-foreground">{eyebrow}</p><h3 className="mt-1 text-sm font-semibold">{title}</h3><p className="mt-2 text-xs leading-5 text-muted-foreground">{detail}</p></div>;
}

function Assistant({ messages, input, setInput, onSubmit, onSuggestion }: { messages: Message[]; input: string; setInput: (value: string) => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void; onSuggestion: (value: string) => void }) {
  return <div className="rounded-xl border border-border bg-card shadow-sm xl:sticky xl:top-6"><div className="flex items-center justify-between border-b border-border p-5 sm:p-6"><div className="flex items-center gap-3"><div className="grid size-9 place-items-center rounded-lg bg-foreground text-background"><Bot className="size-4" /></div><div><h3 className="font-semibold">Maintainer Assistant</h3><p className="mt-0.5 text-xs text-muted-foreground">Powered by local fixture</p></div></div><span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"><span className="size-1.5 rounded-full bg-foreground" /> Ready</span></div><div className="space-y-3 p-5 sm:p-6"><div className="max-h-72 space-y-3 overflow-y-auto pr-1">{messages.map((message, index) => <div key={`${message.role}-${index}`} className={cn("flex", message.role === "user" ? "justify-end" : "justify-start")}><div className={cn("max-w-[92%] rounded-xl px-3.5 py-2.5 text-sm leading-5", message.role === "user" ? "bg-primary text-primary-foreground" : "bg-muted text-foreground")}>{message.text}</div></div>)}</div><div className="flex flex-wrap gap-2">{suggestions.map((suggestion) => <button key={suggestion} type="button" onClick={() => onSuggestion(suggestion)} className="rounded-lg border border-border px-2.5 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">{suggestion}</button>)}</div><form onSubmit={onSubmit} className="flex items-end gap-2 rounded-xl border border-input bg-background p-2 focus-within:border-ring"><textarea value={input} onChange={(event) => setInput(event.target.value)} rows={1} placeholder="Tanya tentang fixture OSS..." className="max-h-24 min-h-9 flex-1 resize-none bg-transparent px-2 py-2 text-sm outline-none placeholder:text-muted-foreground" /><button type="submit" aria-label="Send message" className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground transition-opacity hover:opacity-80"><Send className="size-4" /></button></form><p className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><ShieldCheck className="size-3.5" /> Jawaban contoh memakai data lokal, bukan data live.</p></div></div>;
}
