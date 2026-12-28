"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LogIn } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Login failed");
        return;
      }
      router.push("/collection");
      router.refresh();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh flex items-center justify-center px-4 py-10">
      <div className="card-surface w-full max-w-md p-6 sm:p-8 space-y-6">
        <div className="flex flex-col items-center text-center space-y-2">
          <img
            src="/icon-192.svg"
            alt="PKM TCG Builder"
            className="w-14 h-14 rounded-2xl shadow-md"
          />
          <h1 className="text-2xl font-bold">PKM TCG Builder</h1>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            Sign in to your UK Pokémon card collection &amp; deck builder
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold mb-1.5">
              Username or Email
            </label>
            <input
              type="text"
              required
              autoComplete="username"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="trainer_ash"
              className="input-field"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1.5">
              Password
            </label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="input-field"
            />
          </div>

          {error && (
            <div
              className="text-xs p-3 rounded-xl font-medium"
              style={{
                backgroundColor: "rgba(239,68,68,0.15)",
                color: "var(--danger)",
              }}
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="btn-primary w-full flex items-center justify-center gap-2"
          >
            <LogIn className="w-4 h-4" />
            <span>{loading ? "Signing in..." : "Sign In"}</span>
          </button>
        </form>

        <p
          className="text-center text-xs"
          style={{ color: "var(--text-muted)" }}
        >
          New here?{" "}
          <Link
            href="/register"
            className="font-semibold underline"
            style={{ color: "var(--accent)" }}
          >
            Create an account
          </Link>
        </p>
      </div>
    </div>
  );
}
