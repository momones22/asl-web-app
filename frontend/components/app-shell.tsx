"use client";

import {
  BookOpen,
  CircleHelp,
  Clock3,
  Hand,
  Home,
  Menu,
  Moon,
  Sun,
  X,
} from "lucide-react";
import { useState } from "react";
import { ThemeProvider, useTheme } from "./theme-provider";

export type View = "translator" | "history" | "phrases" | "learn" | "help";

const navItems: Array<{ view: View; label: string; icon: React.ElementType }> = [
  { view: "translator", label: "Translator", icon: Home },
  { view: "history", label: "History", icon: Clock3 },
  { view: "phrases", label: "Learned Phrases", icon: BookOpen },
  { view: "learn", label: "Learn ASL", icon: Hand },
  { view: "help", label: "Help & Support", icon: CircleHelp },
];

function ShellInner({
  children,
  activeView,
  setActiveView,
}: {
  children: React.ReactNode;
  activeView: View;
  setActiveView: (view: View) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <main className="min-h-screen p-3 text-slate-950 dark:text-slate-50 lg:p-5">
      <div className="mx-auto flex min-h-[calc(100vh-24px)] max-w-[1500px] overflow-hidden rounded-[8px] border border-white/80 bg-white/82 shadow-soft backdrop-blur dark:border-slate-800 dark:bg-slate-950/82 lg:min-h-[calc(100vh-40px)]">
        <Sidebar activeView={activeView} setActiveView={setActiveView} />
        <section className="flex min-w-0 flex-1 flex-col">
          <MobileHeader onOpen={() => setOpen(true)} />
          <div className="min-w-0 flex-1 px-4 py-4 sm:px-6 lg:px-8 lg:py-5">{children}</div>
        </section>
      </div>
      {open && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 lg:hidden" onClick={() => setOpen(false)}>
          <div
            className="h-full w-[280px] bg-white p-4 shadow-soft dark:bg-slate-950"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-5 flex items-center justify-between">
              <Brand />
              <button className="rounded-full p-2 hover:bg-slate-100 dark:hover:bg-slate-900" onClick={() => setOpen(false)}>
                <X size={20} />
              </button>
            </div>
            <Navigation activeView={activeView} setActiveView={(view) => { setActiveView(view); setOpen(false); }} />
            <div className="mt-5">
              <ThemeToggle />
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

function Brand() {
  return (
    <div className="flex items-center gap-3">
      <div className="grid h-11 w-11 place-items-center rounded-[8px] bg-brand-50 text-brand-600 dark:bg-brand-500/15">
        <Hand size={26} />
      </div>
      <div>
        <div className="text-2xl font-bold leading-none">ASL</div>
        <div className="text-sm text-slate-500 dark:text-slate-400">Translator</div>
      </div>
    </div>
  );
}

function Sidebar({ activeView, setActiveView }: { activeView: View; setActiveView: (view: View) => void }) {
  return (
    <aside className="hidden w-[248px] shrink-0 border-r border-slate-200/75 bg-white/70 p-5 dark:border-slate-800 dark:bg-slate-950/60 lg:block">
      <div className="mb-8 flex items-center">
        <Brand />
      </div>
      <Navigation activeView={activeView} setActiveView={setActiveView} />
      <div className="mt-8">
        <ThemeToggle />
      </div>
    </aside>
  );
}

function Navigation({ activeView, setActiveView }: { activeView: View; setActiveView: (view: View) => void }) {
  return (
    <nav className="space-y-3">
      {navItems.map((item) => {
        const Icon = item.icon;
        const active = activeView === item.view;
        return (
          <button
            key={item.view}
            onClick={() => setActiveView(item.view)}
            className={`flex h-14 w-full items-center gap-3 rounded-[8px] px-4 text-left text-sm transition ${
              active
                ? "bg-brand-50 font-semibold text-brand-700 dark:bg-brand-500/15 dark:text-brand-100"
                : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-900"
            }`}
          >
            <Icon size={22} />
            {item.label}
          </button>
        );
      })}
    </nav>
  );
}

function MobileHeader({ onOpen }: { onOpen: () => void }) {
  return (
    <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800 lg:hidden">
      <button onClick={onOpen} className="rounded-full p-2 hover:bg-slate-100 dark:hover:bg-slate-900">
        <Menu size={22} />
      </button>
      <div className="font-semibold">
        ASL <span className="text-brand-600">Translator</span>
      </div>
      <ThemeToggle compact />
    </div>
  );
}

function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const { darkMode, toggleDarkMode } = useTheme();
  const Icon = darkMode ? Sun : Moon;
  return (
    <button
      onClick={toggleDarkMode}
      title={darkMode ? "Use light mode" : "Use dark mode"}
      className={`flex items-center justify-center gap-2 rounded-[8px] border border-slate-200 bg-white text-slate-700 transition hover:border-brand-300 hover:text-brand-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 ${
        compact ? "h-10 w-10" : "h-12 w-full px-4 text-sm font-medium"
      }`}
    >
      <Icon size={18} />
      {!compact && <span>{darkMode ? "Light Mode" : "Dark Mode"}</span>}
    </button>
  );
}

export function AppShell({
  children,
  activeView,
  setActiveView,
}: {
  children: React.ReactNode;
  activeView: View;
  setActiveView: (view: View) => void;
}) {
  return (
    <ThemeProvider>
      <ShellInner activeView={activeView} setActiveView={setActiveView}>
        {children}
      </ShellInner>
    </ThemeProvider>
  );
}
