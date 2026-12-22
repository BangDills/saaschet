"use client";

import { useEffect, useState } from "react";
import { Bot, Circle, ClipboardList, Paperclip, Send, Sparkles } from "lucide-react";
import { CeliuzLogo } from "@/components/celiuz-logo";

const prompt = "Buatkan rencana peluncuran untuk dashboard analitik baru kita. Sertakan positioning, milestone, dan kerangka landing page.";
const response = "Saya akan menyusun ini jadi tiga fase fokus dan menghubungkan tiap milestone ke hasil pelanggan yang jelas.";
const stages = ["Posisi", "Bangun", "Luncur"];

export function ProductPreview() {
  const [promptText, setPromptText] = useState("");
  const [responseText, setResponseText] = useState("");
  const [phase, setPhase] = useState<"prompt" | "response" | "complete">("prompt");

  useEffect(() => {
    let cancelled = false;
    let timeout: ReturnType<typeof setTimeout>;
    const type = (text: string, setter: (value: string) => void, done: () => void) => {
      let index = 0;
      const tick = () => {
        if (cancelled) return;
        setter(text.slice(0, index + 1));
        index += 1;
        if (index < text.length) timeout = setTimeout(tick, 18);
        else timeout = setTimeout(done, 650);
      };
      tick();
    };
    const run = () => {
      setPromptText(""); setResponseText(""); setPhase("prompt");
      type(prompt, setPromptText, () => { setPhase("response"); type(response, setResponseText, () => setPhase("complete")); });
    };
    run();
    const loop = setInterval(run, 10500);
    return () => { cancelled = true; clearTimeout(timeout); clearInterval(loop); };
  }, []);

  return (
    <div className="preview-plate relative mx-auto w-full max-w-6xl border border-foreground bg-background">
      <div className="flex items-center justify-between border-b border-foreground px-3 py-3 sm:px-5"><div className="flex items-center gap-2" aria-hidden="true"><Circle className="size-2.5 fill-foreground" /><Circle className="size-2.5" /><Circle className="size-2.5" /></div><span className="hidden font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground sm:block">workspace.celiuz.ai / agent</span><span className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em]"><span className="size-1.5 bg-foreground motion-live-dot" /> Langsung</span></div>
      <div className="grid min-h-[420px] md:grid-cols-[220px_1fr]">
        <aside className="hidden border-r border-foreground p-4 md:flex md:flex-col md:justify-between"><div className="flex flex-col gap-6"><div><p className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">Workspace</p><p className="mt-2 text-sm font-bold">Peluncuran produk</p></div><nav className="flex flex-col gap-1 text-xs" aria-label="Workspace preview"><span className="flex items-center gap-2 bg-foreground px-3 py-2.5 font-semibold text-background"><Bot className="size-4" /> AI Agent</span><span className="flex items-center gap-2 px-3 py-2.5 text-muted-foreground"><ClipboardList className="size-4" /> PRD Builder</span></nav></div><div className="border-t border-border pt-4"><div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider"><span>Kredit</span><span>8.420</span></div><div className="mt-2 h-1 bg-muted"><div className="h-full w-3/4 bg-foreground" /></div></div></aside>
        <div className="flex min-w-0 flex-col"><div className="flex items-center justify-between border-b border-border px-4 py-3 sm:px-6"><div className="flex items-center gap-2"><CeliuzLogo className="size-5 md:hidden" /><div><p className="text-xs font-bold">Celiuz Agent</p><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">GLM 5.2 · Tools aktif</p></div></div><span className="border border-border px-2 py-1 font-mono text-[9px] uppercase tracking-wider">Auto</span></div>
          <div className="flex flex-1 flex-col gap-5 p-4 sm:p-6"><div className="ml-auto max-w-[84%] bg-foreground px-4 py-3 text-sm leading-relaxed text-background sm:max-w-[70%]"><span>{promptText}</span>{phase === "prompt" && <span className="typing-caret bg-background" aria-hidden="true" />}</div><div className="max-w-[92%] border-l-2 border-foreground pl-4 sm:max-w-[78%]"><div className="mb-2 flex items-center gap-2"><Sparkles className="size-3.5 motion-spark" /><span className="font-mono text-[9px] font-bold uppercase tracking-[0.18em]">Respons agen</span>{phase === "response" && <span className="font-mono text-[9px] text-muted-foreground">mengetik...</span>}</div><p className="min-h-[3.5rem] text-sm leading-relaxed text-muted-foreground">{responseText}<span className={phase === "response" ? "typing-caret bg-foreground" : "hidden"} aria-hidden="true" /></p><div className="mt-4 grid grid-cols-3 border border-border text-center">{stages.map((step, index) => <div key={step} className={`motion-stage border-r border-border px-2 py-3 last:border-r-0 ${phase === "complete" ? "motion-stage-active" : ""}`} style={{ animationDelay: `${index * 180}ms` }}><span className="font-mono text-[9px] text-muted-foreground">0{index + 1}</span><p className="mt-1 text-[11px] font-bold">{step}</p></div>)}</div></div></div>
          <div className="m-4 mt-0 border border-foreground bg-background p-3 sm:m-6 sm:mt-0"><p className="text-xs text-muted-foreground">Minta Celiuz membangun, menulis, meneliti, atau membuat...</p><div className="mt-4 flex items-center justify-between"><button type="button" aria-label="Lampirkan file" className="flex size-8 items-center justify-center border border-border text-muted-foreground"><Paperclip className="size-3.5" /></button><button type="button" aria-label="Kirim pesan" className="flex size-8 items-center justify-center bg-foreground text-background"><Send className="size-3.5" /></button></div></div></div>
      </div>
    </div>
  );
}
