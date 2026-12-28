"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import { isValidTheme, type ThemeId } from "@/lib/themes";

interface ThemeContextValue {
  theme: ThemeId;
  setTheme: (next: ThemeId, persistRemote?: boolean) => Promise<void>;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: "pokeball",
  setTheme: async () => {},
});

function applyThemeToDom(theme: ThemeId) {
  if (typeof document === "undefined") return;
  let resolved: string = theme;
  if (theme === "system") {
    resolved = window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  }
  document.documentElement.setAttribute("data-theme", resolved);
}

export function ThemeProvider({
  initialTheme = "pokeball",
  children,
}: {
  initialTheme?: ThemeId;
  children: React.ReactNode;
}) {
  const [theme, setThemeState] = useState<ThemeId>(initialTheme);

  useEffect(() => {
    const saved = window.localStorage.getItem("pkm-theme");
    if (saved && isValidTheme(saved)) {
      setThemeState(saved);
      applyThemeToDom(saved);
    } else {
      applyThemeToDom(initialTheme);
    }

    // Register PWA Service Worker for local artwork & app shell caching
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = () => {
      const current = window.localStorage.getItem("pkm-theme");
      if (current === "system") applyThemeToDom("system");
    };
    mq.addEventListener("change", listener);
    return () => mq.removeEventListener("change", listener);
  }, [initialTheme]);

  const setTheme = async (next: ThemeId, persistRemote = true) => {
    setThemeState(next);
    window.localStorage.setItem("pkm-theme", next);
    applyThemeToDom(next);

    if (persistRemote) {
      await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ theme: next }),
      }).catch(() => {});
    }
  };

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
