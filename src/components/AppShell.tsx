"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BookOpen,
  Camera,
  FolderHeart,
  FolderKanban,
  Heart,
  Layers,
  Library,
  LogOut,
  Repeat,
  Search,
  Settings,
  Trophy,
} from "lucide-react";
import { useTheme } from "./ThemeProvider";
import { isValidTheme } from "@/lib/themes";

interface NavUser {
  id: string;
  username: string;
  role: "admin" | "member";
  theme: string;
}

interface SyncStatus {
  lastUpdatedAt: string | null;
  totalCards: number;
  totalSets: number;
}

const MOBILE_NAV = [
  { href: "/collection", label: "Binder", icon: Library },
  { href: "/cards", label: "Cards", icon: Search },
  { href: "/scan", label: "Scan", icon: Camera, highlight: true },
  { href: "/decks", label: "Decks", icon: Layers },
  { href: "/meta", label: "Meta", icon: Trophy },
];

const DESKTOP_NAV = [
  { href: "/collection", label: "My Collection", icon: Library },
  { href: "/pokedex", label: "Pokédex", icon: BookOpen },
  { href: "/sets", label: "Set Master Tracker", icon: FolderKanban },
  { href: "/cards", label: "UK Card Explorer", icon: Search },
  { href: "/scan", label: "Card Scanner", icon: Camera },
  { href: "/wishlist", label: "Wishlist", icon: Heart },
  { href: "/decks", label: "Deck Builder", icon: Layers },
  { href: "/meta", label: "Popular & Meta", icon: Trophy },
  { href: "/trades", label: "Friend Trades", icon: Repeat },
  { href: "/settings", label: "Settings & Themes", icon: Settings },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { setTheme } = useTheme();
  const [user, setUser] = useState<NavUser | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);

  const isAuthPage =
    pathname === "/login" ||
    pathname === "/register" ||
    pathname.startsWith("/share/") ||
    pathname.endsWith("/print") ||
    pathname.endsWith("/proxies");

  useEffect(() => {
    fetch("/api/sync/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => data && setSyncStatus(data))
      .catch(() => {});

    if (isAuthPage) return;

    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.user) {
          setUser(data.user);
          if (isValidTheme(data.user.theme)) {
            setTheme(data.user.theme, false);
          }
        }
      })
      .catch(() => {});
  }, [isAuthPage, pathname, setTheme]);

  if (isAuthPage) {
    return <>{children}</>;
  }

  const formattedUpdate = syncStatus?.lastUpdatedAt
    ? new Date(syncStatus.lastUpdatedAt).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "Weekly auto-sync pending";

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    router.push("/login");
    router.refresh();
  };

  return (
    <div className="min-h-dvh flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 border-r glass-bar">
        <div className="p-5 flex items-center gap-3 border-b">
          <img
            src="/icon-192.svg"
            alt="PKM TCG Builder"
            className="w-9 h-9 rounded-xl"
          />
          <div>
            <div className="font-bold text-base leading-tight">
              PKM TCG Builder
            </div>
            <div
              className="text-xs"
              style={{ color: "var(--text-muted)" }}
            >
              UK Collector & Decks
            </div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {DESKTOP_NAV.map((item) => {
            const Icon = item.icon;
            const active =
              pathname === item.href ||
              (item.href !== "/" && pathname.startsWith(item.href + "/"));
            return (
              <Link
                key={item.href}
                href={item.href}
                className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors"
                style={{
                  backgroundColor: active ? "var(--accent-soft)" : "transparent",
                  color: active ? "var(--accent)" : "var(--text)",
                }}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t space-y-3">
          {user ? (
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-semibold truncate">
                  {user.username}
                </div>
                <div
                  className="text-xs uppercase tracking-wide"
                  style={{ color: "var(--text-muted)" }}
                >
                  {user.role}
                </div>
              </div>
              <button
                onClick={handleLogout}
                title="Log out"
                className="p-2 rounded-lg hover:opacity-80"
                style={{ backgroundColor: "var(--surface-2)" }}
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <Link
              href="/login"
              className="btn-primary w-full flex items-center justify-center text-sm"
            >
              Sign In
            </Link>
          )}
          <p
            className="text-[11px] leading-snug"
            style={{ color: "var(--text-muted)" }}
          >
            Card &amp; meta data last updated: {formattedUpdate}
          </p>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="no-print md:hidden sticky top-0 z-30 border-b px-4 py-2.5 flex items-center justify-between safe-top glass-bar">
        <Link href="/collection" className="flex items-center gap-2.5">
          <img
            src="/icon-192.svg"
            alt="PKM TCG Builder"
            className="w-7 h-7 rounded-lg"
          />
          <span className="font-bold text-sm tracking-tight">
            PKM TCG Builder
          </span>
        </Link>

        <div className="flex items-center gap-1">
          <Link
            href="/pokedex"
            aria-label="National Pokédex"
            className="p-2.5 rounded-xl"
            style={{
              backgroundColor:
                pathname === "/pokedex" ? "var(--accent-soft)" : "transparent",
              color:
                pathname === "/pokedex" ? "var(--accent)" : "var(--text)",
            }}
          >
            <BookOpen className="w-5 h-5" />
          </Link>
          <Link
            href="/sets"
            aria-label="Set Master Tracker"
            className="p-2.5 rounded-xl"
            style={{
              backgroundColor:
                pathname === "/sets" ? "var(--accent-soft)" : "transparent",
              color: pathname === "/sets" ? "var(--accent)" : "var(--text)",
            }}
          >
            <FolderKanban className="w-5 h-5" />
          </Link>
          <Link
            href="/wishlist"
            aria-label="Wishlist"
            className="p-2.5 rounded-xl"
            style={{
              backgroundColor:
                pathname === "/wishlist" ? "var(--accent-soft)" : "transparent",
              color:
                pathname === "/wishlist" ? "var(--accent)" : "var(--text)",
            }}
          >
            <FolderHeart className="w-5 h-5" />
          </Link>
          <Link
            href="/trades"
            aria-label="Friend Trades"
            className="p-2.5 rounded-xl"
            style={{
              backgroundColor:
                pathname === "/trades" ? "var(--accent-soft)" : "transparent",
              color: pathname === "/trades" ? "var(--accent)" : "var(--text)",
            }}
          >
            <Repeat className="w-5 h-5" />
          </Link>
          <Link
            href="/settings"
            aria-label="Settings & Themes"
            className="p-2.5 rounded-xl"
            style={{
              backgroundColor:
                pathname === "/settings" ? "var(--accent-soft)" : "transparent",
              color:
                pathname === "/settings" ? "var(--accent)" : "var(--text)",
            }}
          >
            <Settings className="w-5 h-5" />
          </Link>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 md:pl-64 pb-24 md:pb-8">
        <div className="max-w-6xl mx-auto px-4 py-4 md:px-8 md:py-6">
          {children}

          {/* Subtle read-only last updated caption (mobile & page footer) */}
          <footer
            className="no-print mt-10 pt-4 border-t text-center md:text-left text-xs"
            style={{ color: "var(--text-muted)" }}
          >
            PKM TCG Builder · UK English Catalog ({syncStatus?.totalCards?.toLocaleString() ?? 0} cards) · Data last updated: {formattedUpdate}
          </footer>
        </div>
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="no-print md:hidden fixed bottom-0 inset-x-0 z-30 border-t px-2 pt-1.5 safe-bottom glass-bar">
        <div className="grid grid-cols-5 gap-1 items-center max-w-md mx-auto">
          {MOBILE_NAV.map((item) => {
            const Icon = item.icon;
            const active =
              pathname === item.href || pathname.startsWith(item.href + "/");
            if (item.highlight) {
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="flex flex-col items-center justify-center py-1"
                >
                  <span
                    className="w-12 h-10 rounded-2xl flex items-center justify-center shadow-lg"
                    style={{
                      background: "var(--btn-gradient, var(--accent))",
                      color: "var(--accent-fg)",
                      boxShadow: "0 4px 14px var(--accent-glow)",
                    }}
                  >
                    <Icon className="w-5 h-5" />
                  </span>
                  <span
                    className="text-[11px] font-semibold mt-0.5"
                    style={{ color: active ? "var(--accent)" : "var(--text-muted)" }}
                  >
                    {item.label}
                  </span>
                </Link>
              );
            }
            return (
              <Link
                key={item.href}
                href={item.href}
                className="flex flex-col items-center justify-center py-1.5 rounded-xl min-h-[48px]"
                style={{
                  color: active ? "var(--accent)" : "var(--text-muted)",
                }}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[11px] font-medium mt-0.5">
                  {item.label}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
