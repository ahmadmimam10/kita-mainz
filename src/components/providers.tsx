"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { years } from "@/lib/data";

type AssistantRequest = { id: number; question: string } | null;

type AppState = {
  year: number;
  yearIndex: number;
  setYear: (year: number) => void;
  assistantOpen: boolean;
  assistantRequest: AssistantRequest;
  openAssistant: (question?: string) => void;
  closeAssistant: () => void;
};

const AppContext = createContext<AppState | null>(null);

export function Providers({ children }: { children: React.ReactNode }) {
  const [year, setYearState] = useState(years[0]);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantRequest, setAssistantRequest] = useState<AssistantRequest>(null);

  // Das gewählte Planungsjahr bleibt beim Wechsel zwischen den Seiten erhalten.
  useEffect(() => {
    const stored = Number(window.sessionStorage.getItem("planungsjahr"));
    if (years.includes(stored)) setYearState(stored);
  }, []);

  const setYear = useCallback((next: number) => {
    if (!years.includes(next)) return;
    setYearState(next);
    try { window.sessionStorage.setItem("planungsjahr", String(next)); } catch { /* privater Modus */ }
  }, []);

  const openAssistant = useCallback((question?: string) => {
    const clean = question?.trim();
    if (clean) setAssistantRequest((current) => ({ id: (current?.id ?? 0) + 1, question: clean }));
    setAssistantOpen(true);
  }, []);
  const closeAssistant = useCallback(() => setAssistantOpen(false), []);

  const value = useMemo(() => ({
    year,
    yearIndex: Math.max(0, years.indexOf(year)),
    setYear,
    assistantOpen,
    assistantRequest,
    openAssistant,
    closeAssistant,
  }), [assistantOpen, assistantRequest, closeAssistant, openAssistant, setYear, year]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const value = useContext(AppContext);
  if (!value) throw new Error("useApp muss innerhalb von <Providers> verwendet werden.");
  return value;
}
