"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeftRight, Repeat, Scale, Settings } from "lucide-react";
import { TradeCalculator } from "@/components/TradeCalculator";

interface TradeCard {
  cardId: string;
  cardName: string;
  setName: string;
  localId: string;
  thumbUrl: string;
  availableQty: number;
  desiredQty: number;
  variant: string;
}

interface FriendTradeGroup {
  username: string;
  isMutual: boolean;
  theyHaveForYou: TradeCard[];
  youHaveForThem: TradeCard[];
}

export default function TradesPage() {
  const [tradeTab, setTradeTab] = useState<"calculator" | "friends">(
    "calculator"
  );
  const [enabled, setEnabled] = useState(false);
  const [friends, setFriends] = useState<FriendTradeGroup[]>([]);
  const [loading, setLoading] = useState(true);

  const loadTrades = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/trades");
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      setEnabled(Boolean(data.enabled));
      setFriends(data.friends ?? []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTrades();
  }, []);

  const optInNow = async () => {
    await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enableTradeMatching: true }),
    });
    loadTrades();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Repeat className="w-6 h-6" style={{ color: "var(--accent)" }} />
            <span>Trades &amp; Value Calculator</span>
          </h1>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            Evaluate face-to-face card swaps in UK GBP or match Wishlists with opted-in friends on this server.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-xl p-1 border gap-1"
            style={{ backgroundColor: "var(--surface)" }}
          >
            <button
              type="button"
              onClick={() => setTradeTab("calculator")}
              className="px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5"
              style={
                tradeTab === "calculator"
                  ? {
                      backgroundColor: "var(--accent)",
                      color: "var(--accent-fg)",
                    }
                  : { color: "var(--text)" }
              }
            >
              <Scale className="w-3.5 h-3.5" />
              <span>Trade Calculator</span>
            </button>
            <button
              type="button"
              onClick={() => setTradeTab("friends")}
              className="px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5"
              style={
                tradeTab === "friends"
                  ? {
                      backgroundColor: "var(--accent)",
                      color: "var(--accent-fg)",
                    }
                  : { color: "var(--text)" }
              }
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>Friend Matches ({friends.length})</span>
            </button>
          </div>
          <Link
            href="/settings"
            className="btn-secondary inline-flex items-center gap-1.5 text-xs px-3 py-2"
          >
            <Settings className="w-4 h-4" />
            <span>Privacy</span>
          </Link>
        </div>
      </div>

      {tradeTab === "calculator" ? (
        <TradeCalculator />
      ) : loading ? (
        <div className="py-10 text-center text-sm opacity-70">
          Checking friend trade matches...
        </div>
      ) : !enabled ? (
        <div className="card-surface p-6 text-center space-y-3 max-w-lg mx-auto">
          <ArrowLeftRight
            className="w-10 h-10 mx-auto"
            style={{ color: "var(--accent)" }}
          />
          <h2 className="text-lg font-bold">Trade Matching is Off</h2>
          <p className="text-xs leading-relaxed" style={{ color: "var(--text-muted)" }}>
            For privacy, Friend Trade Matching is opt-in. When enabled, only friends on this server who also opt in can see matches between your Wishlist and cards you mark &ldquo;For Trade&rdquo; (or ungraded spares above 4 copies if enabled).
          </p>
          <button onClick={optInNow} className="btn-primary text-sm">
            Enable Friend Trade Matching
          </button>
        </div>
      ) : friends.length === 0 ? (
        <div className="card-surface p-8 text-center space-y-2">
          <p className="font-semibold">No trade matches found yet</p>
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            Add cards to your Wishlist and mark spare ungraded cards as &ldquo;For Trade&rdquo; (or turn on auto-offer spares &gt; 4 in Settings). Matches appear automatically when friends opt in too!
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {friends.map((friend) => (
            <div key={friend.username} className="card-surface p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-lg">{friend.username}</div>
                {friend.isMutual && (
                  <span
                    className="text-xs font-bold px-2.5 py-1 rounded-full"
                    style={{
                      backgroundColor: "var(--success)",
                      color: "#052e16",
                    }}
                  >
                    Mutual Trade Match!
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wide opacity-75">
                    {friend.username} has for your Wishlist ({friend.theyHaveForYou.length})
                  </div>
                  {friend.theyHaveForYou.length === 0 ? (
                    <p className="text-xs opacity-60">None right now.</p>
                  ) : (
                    friend.theyHaveForYou.map((c) => (
                      <div
                        key={c.cardId}
                        className="p-2.5 rounded-xl flex items-center gap-3 text-xs"
                        style={{ backgroundColor: "var(--surface-2)" }}
                      >
                        <img
                          src={c.thumbUrl}
                          alt={c.cardName}
                          className="w-10 rounded"
                        />
                        <div className="min-w-0">
                          <div className="font-bold truncate">{c.cardName}</div>
                          <div className="opacity-75">
                            {c.setName} #{c.localId} · {c.availableQty} spare (you want {c.desiredQty})
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wide opacity-75">
                    You have for {friend.username}&rsquo;s Wishlist ({friend.youHaveForThem.length})
                  </div>
                  {friend.youHaveForThem.length === 0 ? (
                    <p className="text-xs opacity-60">None right now.</p>
                  ) : (
                    friend.youHaveForThem.map((c) => (
                      <div
                        key={c.cardId}
                        className="p-2.5 rounded-xl flex items-center gap-3 text-xs"
                        style={{ backgroundColor: "var(--surface-2)" }}
                      >
                        <img
                          src={c.thumbUrl}
                          alt={c.cardName}
                          className="w-10 rounded"
                        />
                        <div className="min-w-0">
                          <div className="font-bold truncate">{c.cardName}</div>
                          <div className="opacity-75">
                            {c.setName} #{c.localId} · {c.availableQty} spare (they want {c.desiredQty})
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
