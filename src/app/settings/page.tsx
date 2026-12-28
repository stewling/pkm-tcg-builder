"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  Copy,
  KeyRound,
  LogOut,
  Palette,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
} from "lucide-react";
import { THEME_OPTIONS, type ThemeId } from "@/lib/themes";
import { useTheme } from "@/components/ThemeProvider";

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
  hasCustomAiKey: boolean;
}

interface InviteRow {
  code: string;
  label: string;
  maxUses: number;
  usesCount: number;
  expiresAt: string | null;
}

interface AdminUsageData {
  aiConfigured: boolean;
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
  const [customAiKey, setCustomAiKey] = useState("");
  const [saveMsg, setSaveMsg] = useState<string | null>(null);

  // Password form
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [pwMsg, setPwMsg] = useState<string | null>(null);

  // Admin panels
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [inviteLabel, setInviteLabel] = useState("");
  const [inviteMaxUses, setInviteMaxUses] = useState(5);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [adminUsage, setAdminUsage] = useState<AdminUsageData | null>(null);
  const [syncTriggering, setSyncTriggering] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const refreshAdminUsage = async () => {
    const r = await fetch("/api/admin/usage");
    if (r.ok) {
      const d = await r.json();
      setAdminUsage(d);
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

        if (u.role === "admin") {
          fetch("/api/admin/invites")
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => d?.invites && setInvites(d.invites));
          fetch("/api/admin/usage")
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => d && setAdminUsage(d));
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
      body: JSON.stringify({ customAiKey: null }),
    });
    setUser((u) => (u ? { ...u, hasCustomAiKey: false } : u));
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
    const res = await fetch("/api/admin/invites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        label: inviteLabel || "Friend Invite",
        maxUses: inviteMaxUses,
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

      {/* Theme Selector */}
      <section className="card-surface p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Palette className="w-5 h-5" style={{ color: "var(--accent)" }} />
          <h2 className="text-lg font-bold">App Theme</h2>
        </div>
        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
          Choose standard Light / Dark / System or pick a Pokémon-inspired palette. Saved to your account across devices.
        </p>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {THEME_OPTIONS.map((opt) => {
            const active = theme === opt.id;
            return (
              <button
                key={opt.id}
                onClick={() => setTheme(opt.id, true)}
                className="p-3 rounded-xl border text-left transition-all flex flex-col justify-between gap-2"
                style={{
                  backgroundColor: active ? "var(--accent-soft)" : "var(--surface-2)",
                  borderColor: active ? "var(--accent)" : "var(--border)",
                }}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1">
                    {opt.swatches.map((hex, i) => (
                      <span
                        key={i}
                        className="w-4 h-4 rounded-full border border-white/20"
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
                  <div className="font-semibold text-xs">{opt.name}</div>
                  <div
                    className="text-[10px] mt-0.5 leading-tight"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {opt.category}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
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

        <div className="pt-2 border-t space-y-2 max-w-md">
          <label className="block text-xs font-semibold">
            Optional Personal Gemini API Key{" "}
            {user?.hasCustomAiKey && (
              <span style={{ color: "var(--success)" }}>(Saved &amp; Encrypted)</span>
            )}
          </label>
          <input
            type="password"
            value={customAiKey}
            onChange={(e) => setCustomAiKey(e.target.value)}
            placeholder={
              user?.hasCustomAiKey
                ? "Enter new key to replace saved key"
                : "Leave blank to use server shared AI quota"
            }
            className="input-field text-sm"
          />
          {user?.hasCustomAiKey && (
            <button
              type="button"
              onClick={clearCustomKey}
              className="text-xs underline"
              style={{ color: "var(--danger)" }}
            >
              Remove personal key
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
                type="number"
                min={1}
                max={100}
                value={inviteMaxUses}
                onChange={(e) =>
                  setInviteMaxUses(Math.max(1, Number(e.target.value) || 1))
                }
                className="input-field text-sm w-24"
                title="Max uses"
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

          {/* AI Credit Usage Monitor */}
          {adminUsage && (
            <div className="space-y-3 pt-4 border-t">
              <h3 className="text-sm font-bold">
                AI Credit Guardrails &amp; Monthly Usage
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div
                  className="p-3 rounded-xl"
                  style={{ backgroundColor: "var(--surface-2)" }}
                >
                  <div className="opacity-70">AI API Status</div>
                  <div className="font-bold text-sm mt-0.5">
                    {adminUsage.aiConfigured
                      ? "Configured (Gemini)"
                      : "Offline / Local-Only Mode"}
                  </div>
                </div>
                <div
                  className="p-3 rounded-xl"
                  style={{ backgroundColor: "var(--surface-2)" }}
                >
                  <div className="opacity-70">Monthly Tokens Used</div>
                  <div className="font-bold text-sm mt-0.5">
                    {adminUsage.monthly.totalTokens.toLocaleString()} /{" "}
                    {adminUsage.monthly.budgetTokens.toLocaleString()}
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
                </div>
              </div>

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
