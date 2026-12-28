"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  KeyRound,
  LogOut,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  SlidersHorizontal,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { THEME_OPTIONS, type ThemeId } from "@/lib/themes";
import { useTheme } from "@/components/ThemeProvider";
import { AI_PROVIDER_CATALOG } from "@/lib/ai/providers";

interface MeUser {
  id: string;
  username: string;
  email: string;
  role: "admin" | "member";
  theme: ThemeId;
  assumeUnlimitedBasicEnergy: boolean;
  enableTradeMatching: boolean;
  autoOfferSparesOverFour: boolean;
  defaultFormat: string;
  aiProvider: string;
  hasCustomAiKey: boolean;
}

interface InviteRow {
  code: string;
  label: string;
  maxUses: number;
  usesCount: number;
  expiresAt: string | null;
}

interface AdminUserRow {
  id: string;
  username: string;
  email: string;
  role: "admin" | "member";
  createdAt: string;
  totalCards: number;
  uniqueCards: number;
  decksCount: number;
  wishlistCount: number;
}

interface ServerAiLimits {
  userDailyScanLimit: number;
  userDailyDeckLimit: number;
  userBurstScansPerMin: number;
  userBurstDecksPerMin: number;
  globalDailyScanLimit: number;
  globalDailyDeckLimit: number;
  globalMonthlyTokenBudget: number;
}

interface AdminUsageData {
  aiConfigured: boolean;
  aiProviders?: string[];
  limits?: ServerAiLimits;
  defaultLimits?: ServerAiLimits;
  hasLimitOverrides?: boolean;
  catalog?: {
    totalSets: number;
    totalCards: number;
    illustratedCards: number;
    fingerprints: number;
    pricedCards?: number;
  };
  monthly: { calls: number; totalTokens: number; budgetTokens: number };
  todayByUser: Array<{
    username: string;
    scans: number;
    decks: number;
    tokens: number;
  }>;
  recentSyncs: Array<{
    id: string;
    status: string;
    newSetsCount: number;
    newCardsCount: number;
    fingerprintsIndexed: number;
    metaDecksUpdated: number;
    summary: string;
    startedAt: string;
    completedAt: string | null;
  }>;
}

export default function SettingsPage() {
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const [user, setUser] = useState<MeUser | null>(null);
  const [unlimitedBasic, setUnlimitedBasic] = useState(true);
  const [tradeMatch, setTradeMatch] = useState(false);
  const [autoSpares, setAutoSpares] = useState(false);
  const [defaultFormat, setDefaultFormat] = useState("unlimited");
  const [aiProvider, setAiProvider] = useState("server");
  const [customAiKey, setCustomAiKey] = useState("");
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [themePickerOpen, setThemePickerOpen] = useState(false);
  const [themeTab, setThemeTab] = useState<"all" | "standard" | "dark" | "light">("all");

  // Password form
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [pwMsg, setPwMsg] = useState<string | null>(null);

  // Import / Export & Collection Reset
  const [importMsg, setImportMsg] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [showResetBox, setShowResetBox] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState("");
  const [resetCustomCols, setResetCustomCols] = useState(true);
  const [resetWishlist, setResetWishlist] = useState(false);
  const [resetDecks, setResetDecks] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetMsg, setResetMsg] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);

  // Admin panels
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [inviteLabel, setInviteLabel] = useState("");
  const [inviteMaxUsesInput, setInviteMaxUsesInput] = useState("5");
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [adminUsers, setAdminUsers] = useState<AdminUserRow[]>([]);
  const [tempPwBanner, setTempPwBanner] = useState<{
    username: string;
    tempPassword: string;
  } | null>(null);
  const [userMgmtMsg, setUserMgmtMsg] = useState<string | null>(null);
  const [adminUsage, setAdminUsage] = useState<AdminUsageData | null>(null);
  const [syncTriggering, setSyncTriggering] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [editLimitsOpen, setEditLimitsOpen] = useState(false);
  const [limitDraftStr, setLimitDraftStr] = useState<
    Record<keyof ServerAiLimits, string> | null
  >(null);
  const [savingLimits, setSavingLimits] = useState(false);
  const [limitsMsg, setLimitsMsg] = useState<string | null>(null);
  const [limitsError, setLimitsError] = useState<string | null>(null);

  const limitsToDraftStr = (
    l: ServerAiLimits
  ): Record<keyof ServerAiLimits, string> => ({
    userDailyScanLimit: String(l.userDailyScanLimit),
    userDailyDeckLimit: String(l.userDailyDeckLimit),
    userBurstScansPerMin: String(l.userBurstScansPerMin),
    userBurstDecksPerMin: String(l.userBurstDecksPerMin),
    globalDailyScanLimit: String(l.globalDailyScanLimit),
    globalDailyDeckLimit: String(l.globalDailyDeckLimit),
    globalMonthlyTokenBudget: String(l.globalMonthlyTokenBudget),
  });

  const refreshAdminUsers = async () => {
    const r = await fetch("/api/admin/users");
    if (r.ok) {
      const d = await r.json();
      if (d?.users) setAdminUsers(d.users);
    }
  };

  const resetFriendPassword = async (target: AdminUserRow) => {
    if (
      !window.confirm(
        `Reset password for "${target.username}"? This will sign them out and generate a one-time temporary password.`
      )
    ) {
      return;
    }
    setUserMgmtMsg(null);
    const res = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reset_password", userId: target.id }),
    });
    const data = await res.json();
    if (res.ok && data.tempPassword) {
      setTempPwBanner({
        username: data.username,
        tempPassword: data.tempPassword,
      });
    } else {
      setUserMgmtMsg(data.error ?? "Failed to reset password.");
    }
  };

  const toggleUserRole = async (target: AdminUserRow) => {
    const nextRole = target.role === "admin" ? "member" : "admin";
    setUserMgmtMsg(null);
    const res = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: target.id, role: nextRole }),
    });
    const data = await res.json();
    if (res.ok) {
      setUserMgmtMsg(`Updated ${target.username} to ${nextRole}.`);
      await refreshAdminUsers();
    } else {
      setUserMgmtMsg(data.error ?? "Failed to update role.");
    }
  };

  const deleteFriendAccount = async (target: AdminUserRow) => {
    if (
      !window.confirm(
        `Permanently delete account "${target.username}" and all their cards, decks, and wishlist? This cannot be undone.`
      )
    ) {
      return;
    }
    setUserMgmtMsg(null);
    const res = await fetch(
      `/api/admin/users?id=${encodeURIComponent(target.id)}`,
      { method: "DELETE" }
    );
    const data = await res.json();
    if (res.ok) {
      setUserMgmtMsg(`Deleted account ${target.username}.`);
      await refreshAdminUsers();
    } else {
      setUserMgmtMsg(data.error ?? "Could not delete account.");
    }
  };

  const refreshAdminUsage = async () => {
    const r = await fetch("/api/admin/usage");
    if (r.ok) {
      const d: AdminUsageData = await r.json();
      setAdminUsage(d);
      if (d.limits) {
        setLimitDraftStr((prev) => prev ?? limitsToDraftStr(d.limits!));
      }
    }
  };

  const saveAdminLimits = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!limitDraftStr) return;
    setSavingLimits(true);
    setLimitsMsg(null);
    setLimitsError(null);
    const parseOr = (s: string, fallback: number, min: number, max: number) => {
      const n = Number.parseInt(s, 10);
      if (!Number.isFinite(n)) return fallback;
      return Math.max(min, Math.min(max, n));
    };
    const payload: ServerAiLimits = {
      globalMonthlyTokenBudget: parseOr(
        limitDraftStr.globalMonthlyTokenBudget,
        5_000_000,
        0,
        500_000_000
      ),
      userDailyScanLimit: parseOr(limitDraftStr.userDailyScanLimit, 40, 0, 10_000),
      userDailyDeckLimit: parseOr(limitDraftStr.userDailyDeckLimit, 10, 0, 1_000),
      globalDailyScanLimit: parseOr(
        limitDraftStr.globalDailyScanLimit,
        200,
        0,
        100_000
      ),
      globalDailyDeckLimit: parseOr(
        limitDraftStr.globalDailyDeckLimit,
        50,
        0,
        10_000
      ),
      userBurstScansPerMin: parseOr(
        limitDraftStr.userBurstScansPerMin,
        6,
        1,
        120
      ),
      userBurstDecksPerMin: parseOr(
        limitDraftStr.userBurstDecksPerMin,
        2,
        1,
        60
      ),
    };
    try {
      const res = await fetch("/api/admin/usage", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setLimitsError(data.error ?? "Failed to update AI guardrails.");
      } else {
        setLimitsMsg("AI guardrails updated — active immediately.");
        setLimitDraftStr(limitsToDraftStr(data.limits));
        await refreshAdminUsage();
      }
    } finally {
      setSavingLimits(false);
    }
  };

  const resetAdminLimitsToDefaults = async () => {
    setSavingLimits(true);
    setLimitsMsg(null);
    setLimitsError(null);
    try {
      const res = await fetch("/api/admin/usage", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resetToDefaults: true }),
      });
      const data = await res.json();
      if (res.ok) {
        setLimitDraftStr(limitsToDraftStr(data.limits));
        setLimitsMsg("Reverted to .env server defaults.");
        await refreshAdminUsage();
      } else {
        setLimitsError(data.error ?? "Could not reset guardrails.");
      }
    } finally {
      setSavingLimits(false);
    }
  };

  useEffect(() => {
    const isRunning = adminUsage?.recentSyncs?.[0]?.status === "running";
    if (!isRunning) return;
    const timer = setInterval(() => {
      refreshAdminUsage().catch(() => {});
    }, 5000);
    return () => clearInterval(timer);
  }, [adminUsage?.recentSyncs]);

  const triggerAdminSync = async () => {
    setSyncTriggering(true);
    setSyncNotice(null);
    try {
      const res = await fetch("/api/admin/sync", { method: "POST" });
      const data = await res.json();
      setSyncNotice(data.message ?? (res.ok ? "Sync started." : data.error));
      await refreshAdminUsage();
    } finally {
      setSyncTriggering(false);
    }
  };

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((data) => {
        if (!data.user) {
          router.push("/login");
          return;
        }
        const u: MeUser = data.user;
        setUser(u);
        setUnlimitedBasic(u.assumeUnlimitedBasicEnergy);
        setTradeMatch(u.enableTradeMatching);
        setAutoSpares(u.autoOfferSparesOverFour);
        setDefaultFormat(u.defaultFormat);
        setAiProvider(u.aiProvider || "server");

        if (u.role === "admin") {
          fetch("/api/admin/invites")
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => d?.invites && setInvites(d.invites));
          fetch("/api/admin/users")
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => d?.users && setAdminUsers(d.users));
          fetch("/api/admin/usage")
            .then((r) => (r.ok ? r.json() : null))
            .then((d: AdminUsageData | null) => {
              if (d) {
                setAdminUsage(d);
                if (d.limits) setLimitDraftStr(limitsToDraftStr(d.limits));
              }
            });
        }
      })
      .catch(() => {});
  }, [router]);

  const savePreferences = async () => {
    setSaveMsg(null);
    const payload: Record<string, unknown> = {
      assumeUnlimitedBasicEnergy: unlimitedBasic,
      enableTradeMatching: tradeMatch,
      autoOfferSparesOverFour: autoSpares,
      defaultFormat,
      aiProvider,
    };
    if (customAiKey.trim()) {
      payload.customAiKey = customAiKey.trim();
    }
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      if (customAiKey.trim()) {
        setUser((u) => (u ? { ...u, aiProvider, hasCustomAiKey: true } : u));
      } else if (aiProvider === "server") {
        setUser((u) => (u ? { ...u, aiProvider: "server", hasCustomAiKey: false } : u));
      }
      setCustomAiKey("");
      setSaveMsg("Settings saved!");
    } else {
      setSaveMsg("Could not save settings.");
    }
  };

  const clearCustomKey = async () => {
    await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ aiProvider: "server", customAiKey: null }),
    });
    setAiProvider("server");
    setUser((u) =>
      u ? { ...u, aiProvider: "server", hasCustomAiKey: false } : u
    );
    setSaveMsg("Removed personal AI key — using server default.");
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    const res = await fetch("/api/auth/password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const data = await res.json();
    if (!res.ok) {
      setPwMsg(data.error ?? "Password update failed");
    } else {
      setCurrentPassword("");
      setNewPassword("");
      setPwMsg("Password updated successfully!");
    }
  };

  const createInvite = async () => {
    const maxUses = Math.max(
      1,
      Math.min(100, Number.parseInt(inviteMaxUsesInput, 10) || 5)
    );
    const res = await fetch("/api/admin/invites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        label: inviteLabel || "Friend Invite",
        maxUses,
        expiresInDays: 30,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      setInvites((prev) => [data.invite, ...prev]);
      setInviteLabel("");
    }
  };

  const deleteInvite = async (code: string) => {
    await fetch(`/api/admin/invites?code=${encodeURIComponent(code)}`, {
      method: "DELETE",
    });
    setInvites((prev) => prev.filter((i) => i.code !== code));
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setImportMsg(null);
    setImportError(null);
    setImporting(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed) ? parsed : parsed.items;
      if (!Array.isArray(list) || list.length === 0) {
        setImportError("No valid items array found in that JSON file.");
        return;
      }
      const res = await fetch("/api/collection/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: list.slice(0, 1000) }),
      });
      const data = await res.json();
      if (res.ok) {
        setImportMsg(
          `Imported ${data.imported} card entries (${data.skipped} skipped).`
        );
      } else {
        setImportError(data.error ?? "Import failed.");
      }
    } catch {
      setImportError("Could not read JSON file — make sure it is a valid backup.");
    } finally {
      setImporting(false);
    }
  };

  const handleCollectionReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (resetConfirmText.trim().toUpperCase() !== "DELETE") return;
    setResetting(true);
    setResetMsg(null);
    setResetError(null);
    try {
      const res = await fetch("/api/collection/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmation: resetConfirmText.trim(),
          includeCustomCollections: resetCustomCols,
          includeWishlist: resetWishlist,
          includeDecks: resetDecks,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setResetError(data.error ?? "Reset failed.");
      } else {
        const d = data.deleted ?? {};
        const parts = [`${d.collectionItems ?? 0} collection entries`];
        if (resetCustomCols) parts.push(`${d.customCollections ?? 0} custom collections`);
        if (resetWishlist) parts.push(`${d.wishlistItems ?? 0} wishlist items`);
        if (resetDecks) parts.push(`${d.decks ?? 0} decks`);
        setResetMsg(`Reset complete — deleted ${parts.join(", ")}.`);
        setResetConfirmText("");
        setShowResetBox(false);
      }
    } catch {
      setResetError("Network error while resetting collection.");
    } finally {
      setResetting(false);
    }
  };

  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold">Settings &amp; Themes</h1>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            {user ? `Signed in as ${user.username} (${user.email})` : "Loading..."}
          </p>
        </div>
        <button
          onClick={logout}
          className="btn-secondary flex items-center gap-1.5 text-sm"
        >
          <LogOut className="w-4 h-4" />
          <span>Log Out</span>
        </button>
      </div>

      {/* Compact Dedicated Theme Section (click to open 20-theme selector) */}
      <section className="card-surface p-5 space-y-4">
        {(() => {
          const activeOpt =
            THEME_OPTIONS.find((o) => o.id === theme) ?? THEME_OPTIONS[0];
          const filteredThemes = THEME_OPTIONS.filter((opt) => {
            if (themeTab === "standard") return opt.category === "Standard";
            if (themeTab === "dark")
              return opt.category === "Pokémon" && opt.tone === "dark";
            if (themeTab === "light")
              return opt.category === "Pokémon" && opt.tone === "light";
            return true;
          });

          return (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: "var(--accent-soft)",
                      color: "var(--accent)",
                    }}
                  >
                    <Palette className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-lg font-bold">App Theme</h2>
                      <span
                        className="text-xs font-semibold px-2 py-0.5 rounded-full"
                        style={{
                          backgroundColor: "var(--surface-2)",
                          color: "var(--accent)",
                        }}
                      >
                        {activeOpt.name}
                      </span>
                    </div>
                    <p
                      className="text-xs truncate"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {activeOpt.description} · {THEME_OPTIONS.length} themes available
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5">
                  <div className="hidden sm:flex items-center gap-1">
                    {activeOpt.swatches.map((hex, i) => (
                      <span
                        key={i}
                        className="w-4 h-4 rounded-full border border-white/25 shadow-sm"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setThemePickerOpen((o) => !o)}
                    className="btn-secondary text-xs inline-flex items-center gap-1.5 px-3.5"
                  >
                    <span>
                      {themePickerOpen ? "Hide Themes" : "Change Theme"}
                    </span>
                    {themePickerOpen ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              {themePickerOpen && (
                <div className="space-y-3 pt-3 border-t">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          ["all", `All (${THEME_OPTIONS.length})`],
                          ["standard", "Standard (3)"],
                          ["dark", "Pokémon Dark (15)"],
                          ["light", "Pokémon Light (2)"],
                        ] as const
                      ).map(([tabKey, label]) => (
                        <button
                          key={tabKey}
                          type="button"
                          onClick={() => setThemeTab(tabKey)}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold border"
                          style={{
                            backgroundColor:
                              themeTab === tabKey
                                ? "var(--accent)"
                                : "var(--surface-2)",
                            color:
                              themeTab === tabKey
                                ? "var(--accent-fg)"
                                : "var(--text)",
                          }}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <span
                      className="text-[11px]"
                      style={{ color: "var(--text-muted)" }}
                    >
                      Tap any theme to preview &amp; save instantly
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 max-h-[420px] overflow-y-auto pr-0.5">
                    {filteredThemes.map((opt) => {
                      const active = theme === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setTheme(opt.id, true)}
                          className="p-3 rounded-xl border text-left transition-all flex flex-col justify-between gap-2"
                          style={{
                            backgroundColor: active
                              ? "var(--accent-soft)"
                              : "var(--surface-2)",
                            borderColor: active
                              ? "var(--accent)"
                              : "var(--border)",
                          }}
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-1">
                              {opt.swatches.map((hex, i) => (
                                <span
                                  key={i}
                                  className="w-4 h-4 rounded-full border border-white/25"
                                  style={{ backgroundColor: hex }}
                                />
                              ))}
                            </div>
                            {active && (
                              <Check
                                className="w-4 h-4"
                                style={{ color: "var(--accent)" }}
                              />
                            )}
                          </div>
                          <div>
                            <div className="font-semibold text-xs leading-snug">
                              {opt.name}
                            </div>
                            <div
                              className="text-[10px] mt-0.5 leading-tight line-clamp-2"
                              style={{ color: "var(--text-muted)" }}
                            >
                              {opt.description}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          );
        })()}
      </section>

      {/* Deck, Collector & Privacy Preferences */}
      <section className="card-surface p-5 space-y-4">
        <h2 className="text-lg font-bold">Collector, Deck &amp; Trade Preferences</h2>

        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={unlimitedBasic}
            onChange={(e) => setUnlimitedBasic(e.target.checked)}
            className="w-5 h-5 mt-0.5"
          />
          <div>
            <div className="text-sm font-semibold">
              Assume Unlimited Basic Energy
            </div>
            <div className="text-xs" style={{ color: "var(--text-muted)" }}>
              Recommended — saves scanning piles of Basic Fire/Water/Grass Energy cards when generating decks.
            </div>
          </div>
        </label>

        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={tradeMatch}
            onChange={(e) => setTradeMatch(e.target.checked)}
            className="w-5 h-5 mt-0.5"
          />
          <div>
            <div className="text-sm font-semibold">
              Opt-In to Friend Trade Matcher
            </div>
            <div className="text-xs" style={{ color: "var(--text-muted)" }}>
              Allows other opted-in friends on this server to see matches between your Wishlist and cards marked &ldquo;For Trade&rdquo;. Off by default.
            </div>
          </div>
        </label>

        {tradeMatch && (
          <label className="flex items-start gap-3 cursor-pointer pl-7">
            <input
              type="checkbox"
              checked={autoSpares}
              onChange={(e) => setAutoSpares(e.target.checked)}
              className="w-5 h-5 mt-0.5"
            />
            <div>
              <div className="text-sm font-semibold">
                Auto-offer ungraded spares over 4 copies
              </div>
              <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                Automatically includes any ungraded duplicates beyond a full 4-card playset in trade matching.
              </div>
            </div>
          </label>
        )}

        <div className="max-w-xs">
          <label className="block text-xs font-semibold mb-1.5">
            Default Deck Format
          </label>
          <select
            value={defaultFormat}
            onChange={(e) => setDefaultFormat(e.target.value)}
            className="input-field text-sm"
          >
            <option value="unlimited">Casual / Unlimited (All UK Eras)</option>
            <option value="standard">Standard</option>
            <option value="expanded">Expanded</option>
            <option value="glc">Gym Leader Challenge (GLC)</option>
          </select>
        </div>

        <div className="pt-3 border-t space-y-2.5 max-w-lg">
          <div>
            <label className="block text-xs font-semibold">
              Optional Personal AI Provider (Card Scanner &amp; Deck Builder){" "}
              {user?.hasCustomAiKey && (
                <span style={{ color: "var(--success)" }}>
                  (Saved &amp; Encrypted)
                </span>
              )}
            </label>
            <p className="text-[11px] mt-0.5" style={{ color: "var(--text-muted)" }}>
              Use your own free-tier or paid AI service (Gemini, Groq, OpenRouter, Ollama, OpenAI, or Claude) — encrypted at rest and never shared with other users.
            </p>
          </div>

          <select
            value={aiProvider}
            onChange={(e) => setAiProvider(e.target.value)}
            className="input-field text-sm"
            aria-label="Personal AI Provider"
          >
            <option value="server">Server Default (Shared Quota / Offline)</option>
            {AI_PROVIDER_CATALOG.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {p.tier}
              </option>
            ))}
          </select>

          {aiProvider !== "server" && (() => {
            const meta = AI_PROVIDER_CATALOG.find((p) => p.id === aiProvider);
            return (
              <div className="space-y-2">
                <input
                  type={meta?.isUrlInsteadOfKey ? "url" : "password"}
                  value={customAiKey}
                  onChange={(e) => setCustomAiKey(e.target.value)}
                  placeholder={
                    user?.hasCustomAiKey
                      ? meta?.isUrlInsteadOfKey
                        ? "Enter new Ollama URL to replace saved URL"
                        : "Enter new key to replace saved key"
                      : meta?.placeholder ?? "Paste your API key"
                  }
                  className="input-field text-sm"
                />
                {meta && (
                  <div
                    className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
                    style={{ color: "var(--text-muted)" }}
                  >
                    <span>{meta.summary}</span>
                    <a
                      href={meta.signupUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline font-semibold inline-flex items-center gap-1 shrink-0"
                      style={{ color: "var(--accent)" }}
                    >
                      <span>Get Key / Info</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                )}
              </div>
            );
          })()}

          {user?.hasCustomAiKey && (
            <button
              type="button"
              onClick={clearCustomKey}
              className="text-xs underline"
              style={{ color: "var(--danger)" }}
            >
              Remove saved personal key &amp; revert to server default
            </button>
          )}
        </div>

        <div className="flex items-center gap-3">
          <button onClick={savePreferences} className="btn-primary text-sm">
            Save Preferences
          </button>
          {saveMsg && (
            <span className="text-xs font-medium" style={{ color: "var(--success)" }}>
              {saveMsg}
            </span>
          )}
        </div>
      </section>

      {/* Collection Import, Export & Spreadsheets */}
      <section className="card-surface p-5 space-y-4">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="w-5 h-5" style={{ color: "var(--accent)" }} />
          <h2 className="text-lg font-bold">
            Import, Export &amp; Spreadsheets
          </h2>
        </div>
        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
          Export your owned collection with variants, conditions, custom collections, and UK GBP market prices into Microsoft Excel, Google Sheets, or a JSON backup — or restore a previous backup.
        </p>

        <div className="flex flex-wrap gap-2.5">
          <a
            href="/api/collection/export?format=xlsx"
            className="btn-primary inline-flex items-center gap-1.5 text-xs px-4"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Export Excel / Sheets (.xlsx)</span>
          </a>
          <a
            href="/api/collection/export?format=csv"
            className="btn-secondary inline-flex items-center gap-1.5 text-xs px-4"
          >
            <Download className="w-4 h-4" />
            <span>Export CSV (.csv)</span>
          </a>
          <a
            href="/api/collection/export?format=json"
            className="btn-secondary inline-flex items-center gap-1.5 text-xs px-4"
          >
            <Download className="w-4 h-4" />
            <span>Backup JSON (.json)</span>
          </a>
          <label className="btn-secondary inline-flex items-center gap-1.5 text-xs px-4 cursor-pointer">
            <Upload className="w-4 h-4" />
            <span>{importing ? "Importing..." : "Import JSON Backup"}</span>
            <input
              type="file"
              accept=".json,application/json"
              disabled={importing}
              onChange={handleImportJson}
              className="hidden"
            />
          </label>
        </div>

        <div
          className="p-3 rounded-xl text-xs flex flex-wrap items-center justify-between gap-2 border"
          style={{ backgroundColor: "var(--surface-2)" }}
        >
          <span style={{ color: "var(--text-muted)" }}>
            <strong>Using Google Sheets?</strong> Download the{" "}
            <code className="px-1 rounded bg-black/20">.xlsx</code> or{" "}
            <code className="px-1 rounded bg-black/20">.csv</code> file above, open Google Sheets, and click{" "}
            <strong>File → Import → Upload</strong> (includes Summary tab &amp; GBP currency formatting).
          </span>
          <a
            href="https://sheets.new"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold shrink-0 underline"
            style={{ color: "var(--accent)" }}
          >
            <span>Open New Google Sheet</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        {importMsg && (
          <p className="text-xs font-semibold" style={{ color: "var(--success)" }}>
            {importMsg}
          </p>
        )}
        {importError && (
          <p className="text-xs font-semibold" style={{ color: "var(--danger)" }}>
            {importError}
          </p>
        )}
      </section>

      {/* Password Change */}
      <section className="card-surface p-5 space-y-4">
        <div className="flex items-center gap-2">
          <KeyRound className="w-5 h-5" style={{ color: "var(--accent)" }} />
          <h2 className="text-lg font-bold">Change Password</h2>
        </div>
        <form onSubmit={changePassword} className="space-y-3 max-w-md">
          <input
            type="password"
            required
            placeholder="Current password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="input-field text-sm"
          />
          <input
            type="password"
            required
            minLength={8}
            placeholder="New password (min 8 chars)"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="input-field text-sm"
          />
          <div className="flex items-center gap-3">
            <button type="submit" className="btn-secondary text-sm">
              Update Password
            </button>
            {pwMsg && <span className="text-xs font-medium">{pwMsg}</span>}
          </div>
        </form>
      </section>

      {/* Danger Zone: Full Collection Reset */}
      <section
        className="card-surface p-5 space-y-4"
        style={{ borderColor: "color-mix(in srgb, var(--danger) 50%, var(--border))" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2
              className="text-lg font-bold flex items-center gap-2"
              style={{ color: "var(--danger)" }}
            >
              <AlertTriangle className="w-5 h-5" />
              <span>Reset My Collection</span>
            </h2>
            <p className="text-xs mt-0.5" style={{ color: "var(--text-muted)" }}>
              Permanently wipe your owned cards to start fresh. Export a JSON or Excel backup above first — this cannot be undone.
            </p>
          </div>
          {!showResetBox && (
            <button
              type="button"
              onClick={() => {
                setShowResetBox(true);
                setResetMsg(null);
                setResetError(null);
              }}
              className="btn-secondary text-xs px-4 font-semibold"
              style={{
                color: "var(--danger)",
                borderColor: "var(--danger)",
              }}
            >
              Reset Collection...
            </button>
          )}
        </div>

        {resetMsg && (
          <p className="text-xs font-semibold" style={{ color: "var(--success)" }}>
            {resetMsg}
          </p>
        )}

        {showResetBox && (
          <form
            onSubmit={handleCollectionReset}
            className="p-4 rounded-2xl border space-y-3"
            style={{
              backgroundColor: "rgba(239, 68, 68, 0.08)",
              borderColor: "var(--danger)",
            }}
          >
            <div className="text-xs font-bold" style={{ color: "var(--danger)" }}>
              Select what to permanently delete from your account:
            </div>

            <div className="space-y-2 text-xs">
              <label className="flex items-center gap-2 opacity-90">
                <input type="checkbox" checked disabled className="w-4 h-4" />
                <span>All owned cards &amp; graded slabs in My Binder (required)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={resetCustomCols}
                  onChange={(e) => setResetCustomCols(e.target.checked)}
                  className="w-4 h-4"
                />
                <span>All Custom Collections (e.g. Ditto Collection)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={resetWishlist}
                  onChange={(e) => setResetWishlist(e.target.checked)}
                  className="w-4 h-4"
                />
                <span>Also clear my Card Wishlist</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={resetDecks}
                  onChange={(e) => setResetDecks(e.target.checked)}
                  className="w-4 h-4"
                />
                <span>Also delete all my Saved Decks</span>
              </label>
            </div>

            <div className="space-y-1.5 pt-1 max-w-sm">
              <label className="text-xs font-semibold block">
                Type <code className="px-1.5 py-0.5 rounded bg-black/25 font-bold">DELETE</code> below to confirm:
              </label>
              <input
                type="text"
                value={resetConfirmText}
                onChange={(e) => setResetConfirmText(e.target.value)}
                placeholder="Type DELETE"
                autoComplete="off"
                className="input-field text-sm font-mono uppercase"
              />
            </div>

            {resetError && (
              <p className="text-xs font-semibold" style={{ color: "var(--danger)" }}>
                {resetError}
              </p>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="submit"
                disabled={
                  resetting ||
                  resetConfirmText.trim().toUpperCase() !== "DELETE"
                }
                className="px-4 py-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40"
                style={{
                  backgroundColor: "var(--danger)",
                  color: "#ffffff",
                }}
              >
                <Trash2 className="w-4 h-4" />
                <span>
                  {resetting ? "Resetting..." : "Permanently Delete Collection"}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowResetBox(false);
                  setResetConfirmText("");
                  setResetError(null);
                }}
                className="btn-secondary text-xs px-4"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Admin Controls */}
      {user?.role === "admin" && (
        <section className="card-surface p-5 space-y-6">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5" style={{ color: "var(--accent)" }} />
            <h2 className="text-lg font-bold">Server Admin</h2>
          </div>

          {/* Invite Codes */}
          <div className="space-y-3">
            <h3 className="text-sm font-bold">Invite Codes for Friends</h3>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={inviteLabel}
                onChange={(e) => setInviteLabel(e.target.value)}
                placeholder="Label (e.g. Friday TCG Group)"
                className="input-field text-sm flex-1 min-w-[180px]"
              />
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={inviteMaxUsesInput}
                onChange={(e) =>
                  setInviteMaxUsesInput(
                    e.target.value.replace(/[^0-9]/g, "").slice(0, 3)
                  )
                }
                onBlur={() =>
                  setInviteMaxUsesInput(
                    String(
                      Math.max(
                        1,
                        Math.min(100, Number.parseInt(inviteMaxUsesInput, 10) || 5)
                      )
                    )
                  )
                }
                placeholder="Uses"
                className="input-field text-sm w-24 text-center"
                title="Max uses (1–100)"
              />
              <button
                onClick={createInvite}
                className="btn-primary text-sm flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>Generate Code</span>
              </button>
            </div>

            <div className="space-y-2">
              {invites.map((inv) => (
                <div
                  key={inv.code}
                  className="flex items-center justify-between gap-2 p-3 rounded-xl border text-xs"
                  style={{ backgroundColor: "var(--surface-2)" }}
                >
                  <div>
                    <span className="font-mono font-bold text-sm">
                      {inv.code}
                    </span>
                    <span className="ml-2 opacity-75">
                      {inv.label || "Invite"} · {inv.usesCount}/{inv.maxUses} uses
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(inv.code);
                        setCopiedCode(inv.code);
                        setTimeout(() => setCopiedCode(null), 1500);
                      }}
                      className="p-2 rounded-lg border"
                      title="Copy invite code"
                    >
                      {copiedCode === inv.code ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      onClick={() => deleteInvite(inv.code)}
                      className="p-2 rounded-lg border"
                      style={{ color: "var(--danger)" }}
                      title="Revoke invite"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Registered Accounts (Admin User Management) */}
          <div className="space-y-3 pt-4 border-t">
            <h3 className="text-sm font-bold flex items-center gap-1.5">
              <Users className="w-4 h-4" style={{ color: "var(--accent)" }} />
              <span>Registered Accounts ({adminUsers.length})</span>
            </h3>

            {tempPwBanner && (
              <div
                className="p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2"
                style={{
                  backgroundColor: "rgba(16,185,129,0.12)",
                  borderColor: "var(--success)",
                }}
              >
                <div>
                  <div className="font-bold" style={{ color: "var(--success)" }}>
                    One-Time Temporary Password for {tempPwBanner.username}:
                  </div>
                  <div className="font-mono text-sm font-extrabold mt-0.5">
                    {tempPwBanner.tempPassword}
                  </div>
                  <div className="opacity-75 mt-0.5">
                    Send this to your friend so they can log in and set a new password under Settings.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(tempPwBanner.tempPassword);
                    setCopiedCode(tempPwBanner.tempPassword);
                    setTimeout(() => setCopiedCode(null), 1500);
                  }}
                  className="btn-primary text-xs px-3 py-1.5 inline-flex items-center gap-1"
                >
                  {copiedCode === tempPwBanner.tempPassword ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {copiedCode === tempPwBanner.tempPassword ? "Copied" : "Copy"}
                  </span>
                </button>
              </div>
            )}

            {userMgmtMsg && (
              <p className="text-xs font-semibold" style={{ color: "var(--success)" }}>
                {userMgmtMsg}
              </p>
            )}

            <div className="space-y-2">
              {adminUsers.map((acct) => {
                const isSelf = acct.id === user?.id;
                return (
                  <div
                    key={acct.id}
                    className="p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs"
                    style={{ backgroundColor: "var(--surface-2)" }}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-sm">{acct.username}</span>
                        <span
                          className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded"
                          style={{
                            backgroundColor:
                              acct.role === "admin"
                                ? "var(--accent)"
                                : "var(--surface)",
                            color:
                              acct.role === "admin"
                                ? "var(--accent-fg)"
                                : "var(--text-muted)",
                          }}
                        >
                          {acct.role}
                        </span>
                        {isSelf && (
                          <span className="text-[10px] opacity-65">(You)</span>
                        )}
                      </div>
                      <div className="opacity-75 text-[11px] truncate">
                        {acct.email} · {acct.totalCards.toLocaleString()} cards (
                        {acct.uniqueCards} unique) · {acct.decksCount} decks ·{" "}
                        {acct.wishlistCount} wishlist
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => resetFriendPassword(acct)}
                        className="btn-secondary text-[11px] px-2.5 py-1.5 inline-flex items-center gap-1"
                        title="Generate a one-time temporary password"
                      >
                        <KeyRound className="w-3 h-3" />
                        <span>Reset PW</span>
                      </button>
                      {!isSelf && (
                        <>
                          <button
                            type="button"
                            onClick={() => toggleUserRole(acct)}
                            className="btn-secondary text-[11px] px-2.5 py-1.5"
                          >
                            {acct.role === "admin" ? "Demote" : "Make Admin"}
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteFriendAccount(acct)}
                            className="p-1.5 rounded-lg border"
                            style={{ color: "var(--danger)" }}
                            title={`Delete ${acct.username}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* AI Credit Usage Monitor & Editable Guardrails */}
          {adminUsage && (
            <div className="space-y-3 pt-4 border-t">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-bold">
                    AI Credit Guardrails &amp; Monthly Usage
                  </h3>
                  {adminUsage.hasLimitOverrides && (
                    <span
                      className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                      style={{
                        backgroundColor: "var(--accent)",
                        color: "var(--accent-fg)",
                      }}
                    >
                      Custom Admin Limits
                    </span>
                  )}
                </div>
                {adminUsage.limits && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!editLimitsOpen && adminUsage.limits) {
                        setLimitDraftStr(limitsToDraftStr(adminUsage.limits));
                      }
                      setLimitsMsg(null);
                      setLimitsError(null);
                      setEditLimitsOpen((v) => !v);
                    }}
                    className="btn-secondary text-xs inline-flex items-center gap-1.5 px-3 py-1.5"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>
                      {editLimitsOpen ? "Close Editor" : "Edit Guardrails"}
                    </span>
                  </button>
                )}
              </div>

              {(() => {
                const used = adminUsage.monthly.totalTokens;
                const budget = adminUsage.monthly.budgetTokens;
                const pct =
                  budget > 0 ? Math.min(100, Math.round((used / budget) * 100)) : 100;
                return (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                    <div
                      className="p-3 rounded-xl"
                      style={{ backgroundColor: "var(--surface-2)" }}
                    >
                      <div className="opacity-70">AI API Status</div>
                      <div className="font-bold text-sm mt-0.5">
                        {adminUsage.aiConfigured
                          ? adminUsage.aiProviders?.join(" → ") || "Configured"
                          : "Offline / Local-Only Mode"}
                      </div>
                    </div>
                    <div
                      className="p-3 rounded-xl"
                      style={{ backgroundColor: "var(--surface-2)" }}
                    >
                      <div className="flex items-center justify-between gap-2 opacity-70">
                        <span>Monthly Tokens Used</span>
                        <span className="font-bold">
                          {budget === 0 ? "Paused" : `${pct}%`}
                        </span>
                      </div>
                      <div className="font-bold text-sm mt-0.5">
                        {used.toLocaleString()} / {budget.toLocaleString()}
                      </div>
                      <div
                        className="mt-1.5 h-1.5 rounded-full overflow-hidden"
                        style={{ backgroundColor: "var(--border)" }}
                      >
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${budget === 0 ? 100 : pct}%`,
                            backgroundColor:
                              budget === 0 || pct >= 90
                                ? "var(--danger)"
                                : pct >= 70
                                  ? "#f59e0b"
                                  : "var(--success)",
                          }}
                        />
                      </div>
                    </div>
                    <div
                      className="p-3 rounded-xl"
                      style={{ backgroundColor: "var(--surface-2)" }}
                    >
                      <div className="opacity-70">Monthly AI Calls</div>
                      <div className="font-bold text-sm mt-0.5">
                        {adminUsage.monthly.calls.toLocaleString()} calls
                      </div>
                      {adminUsage.limits && (
                        <div className="text-[11px] opacity-70 mt-0.5">
                          Caps: {adminUsage.limits.userDailyScanLimit} scans &amp;{" "}
                          {adminUsage.limits.userDailyDeckLimit} decks / user / day
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              {editLimitsOpen && limitDraftStr && (
                <form
                  onSubmit={saveAdminLimits}
                  className="p-4 rounded-2xl border space-y-4"
                  style={{ backgroundColor: "var(--surface-2)" }}
                >
                  <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                    Adjust shared server AI limits live — changes take effect immediately without restarting Docker. Set any daily/monthly cap to{" "}
                    <strong className="font-mono">0</strong> to pause shared AI credits while keeping offline/local scanning active.
                  </div>

                  {/* Monthly Token Budget with quick presets */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold">
                      Global Monthly Token Budget
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        value={limitDraftStr.globalMonthlyTokenBudget}
                        onChange={(e) =>
                          setLimitDraftStr({
                            ...limitDraftStr,
                            globalMonthlyTokenBudget: e.target.value.replace(
                              /[^0-9]/g,
                              ""
                            ),
                          })
                        }
                        className="input-field text-sm w-44 font-mono"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          { label: "Pause (0)", value: 0 },
                          { label: "1M", value: 1_000_000 },
                          { label: "5M", value: 5_000_000 },
                          { label: "10M", value: 10_000_000 },
                          { label: "25M", value: 25_000_000 },
                        ].map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() =>
                              setLimitDraftStr({
                                ...limitDraftStr,
                                globalMonthlyTokenBudget: String(preset.value),
                              })
                            }
                            className="px-2.5 py-1 rounded-lg border text-[11px] font-semibold"
                            style={
                              Number(limitDraftStr.globalMonthlyTokenBudget) ===
                              preset.value
                                ? {
                                    backgroundColor: "var(--accent)",
                                    color: "var(--accent-fg)",
                                    borderColor: "var(--accent)",
                                  }
                                : { backgroundColor: "var(--surface)" }
                            }
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Daily & Burst Limits Grid (free-typing mobile numeric inputs) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                    {(
                      [
                        { key: "userDailyScanLimit", label: "Per-User Daily Scans" },
                        { key: "userDailyDeckLimit", label: "Per-User Daily AI Decks" },
                        { key: "globalDailyScanLimit", label: "Server Daily Scans Cap" },
                        { key: "globalDailyDeckLimit", label: "Server Daily AI Decks Cap" },
                        { key: "userBurstScansPerMin", label: "Burst Limit: Scans / Min" },
                        { key: "userBurstDecksPerMin", label: "Burst Limit: Decks / Min" },
                      ] as const
                    ).map((field) => (
                      <div key={field.key}>
                        <label className="block font-semibold mb-1">
                          {field.label}
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          value={limitDraftStr[field.key]}
                          onChange={(e) =>
                            setLimitDraftStr({
                              ...limitDraftStr,
                              [field.key]: e.target.value.replace(/[^0-9]/g, ""),
                            })
                          }
                          className="input-field text-sm font-mono"
                        />
                      </div>
                    ))}
                  </div>

                  {limitsMsg && (
                    <p
                      className="text-xs font-semibold"
                      style={{ color: "var(--success)" }}
                    >
                      {limitsMsg}
                    </p>
                  )}
                  {limitsError && (
                    <p
                      className="text-xs font-semibold"
                      style={{ color: "var(--danger)" }}
                    >
                      {limitsError}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="submit"
                      disabled={savingLimits}
                      className="btn-primary text-xs inline-flex items-center gap-1.5 px-4 disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{savingLimits ? "Saving..." : "Save Guardrails"}</span>
                    </button>
                    {adminUsage.hasLimitOverrides && (
                      <button
                        type="button"
                        disabled={savingLimits}
                        onClick={resetAdminLimitsToDefaults}
                        className="btn-secondary text-xs inline-flex items-center gap-1.5 px-3.5 disabled:opacity-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reset to .env Defaults</span>
                      </button>
                    )}
                  </div>
                </form>
              )}

              {adminUsage.todayByUser.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold opacity-75">
                    Today&apos;s AI Usage by Account
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    {adminUsage.todayByUser.map((u) => (
                      <div
                        key={u.username}
                        className="px-3 py-2 rounded-xl flex items-center justify-between gap-2"
                        style={{ backgroundColor: "var(--surface-2)" }}
                      >
                        <span className="font-semibold">{u.username}</span>
                        <span className="opacity-80">
                          {u.scans} scans · {u.decks} decks ·{" "}
                          {u.tokens.toLocaleString()} tok
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2.5 pt-4 border-t">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold">
                      Catalog, Rules &amp; Meta Sync (Admin Only)
                    </div>
                    <div
                      className="text-xs"
                      style={{ color: "var(--text-muted)" }}
                    >
                      Runs automatically every week. Regular users cannot trigger refreshes.
                    </div>
                  </div>
                  <button
                    onClick={triggerAdminSync}
                    disabled={
                      syncTriggering ||
                      adminUsage.recentSyncs[0]?.status === "running"
                    }
                    className="btn-primary text-xs inline-flex items-center gap-1.5 px-3.5 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${
                        syncTriggering ||
                        adminUsage.recentSyncs[0]?.status === "running"
                          ? "animate-spin"
                          : ""
                      }`}
                    />
                    <span>
                      {adminUsage.recentSyncs[0]?.status === "running"
                        ? "Sync Running..."
                        : syncTriggering
                          ? "Starting..."
                          : "Sync Now"}
                    </span>
                  </button>
                </div>

                {adminUsage.catalog && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                    <div
                      className="p-3 rounded-xl"
                      style={{ backgroundColor: "var(--surface-2)" }}
                    >
                      <div className="opacity-70">UK Sets / Cards</div>
                      <div className="font-bold text-sm mt-0.5">
                        {adminUsage.catalog.totalSets.toLocaleString()} sets ·{" "}
                        {adminUsage.catalog.totalCards.toLocaleString()} cards
                      </div>
                    </div>
                    <div
                      className="p-3 rounded-xl"
                      style={{ backgroundColor: "var(--surface-2)" }}
                    >
                      <div className="opacity-70">Cards With Artwork</div>
                      <div className="font-bold text-sm mt-0.5">
                        {adminUsage.catalog.illustratedCards.toLocaleString()} /{" "}
                        {adminUsage.catalog.totalCards.toLocaleString()}
                      </div>
                    </div>
                    <div
                      className="p-3 rounded-xl"
                      style={{ backgroundColor: "var(--surface-2)" }}
                    >
                      <div className="opacity-70">Visual Fingerprints</div>
                      <div
                        className="font-bold text-sm mt-0.5"
                        style={{ color: "var(--accent)" }}
                      >
                        {adminUsage.catalog.fingerprints.toLocaleString()} /{" "}
                        {adminUsage.catalog.illustratedCards.toLocaleString()} (
                        {adminUsage.catalog.illustratedCards > 0
                          ? Math.min(
                              100,
                              Math.round(
                                (adminUsage.catalog.fingerprints /
                                  adminUsage.catalog.illustratedCards) *
                                  100
                              )
                            )
                          : 0}
                        %)
                      </div>
                    </div>
                    <div
                      className="p-3 rounded-xl"
                      style={{ backgroundColor: "var(--surface-2)" }}
                    >
                      <div className="opacity-70">GBP Prices Cached</div>
                      <div
                        className="font-bold text-sm mt-0.5"
                        style={{ color: "var(--success)" }}
                      >
                        {(adminUsage.catalog.pricedCards ?? 0).toLocaleString()} /{" "}
                        {adminUsage.catalog.totalCards.toLocaleString()}
                      </div>
                    </div>
                  </div>
                )}

                {syncNotice && (
                  <p
                    className="text-xs font-medium"
                    style={{ color: "var(--success)" }}
                  >
                    {syncNotice}
                  </p>
                )}

                {adminUsage.recentSyncs.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <div className="text-xs font-semibold opacity-75">
                      Recent Sync Runs
                    </div>
                    {adminUsage.recentSyncs.slice(0, 5).map((run) => (
                      <div
                        key={run.id}
                        className="p-2.5 rounded-xl text-xs flex flex-wrap justify-between gap-2"
                        style={{ backgroundColor: "var(--surface-2)" }}
                      >
                        <span>
                          <strong className="uppercase">{run.status}</strong> —{" "}
                          {run.summary ||
                            (run.status === "running"
                              ? "Syncing UK sets, artwork & fingerprints in background..."
                              : "Completed")}
                        </span>
                        <span className="opacity-70">
                          {new Date(run.startedAt).toLocaleString("en-GB")}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
