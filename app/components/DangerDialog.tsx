"use client";

import { useEffect, useId, useState } from "react";
import { ShieldAlert } from "lucide-react";
import { apiJson, errorMessage } from "../lib/api";

interface DangerDialogProps {
  /** Short description of the action, e.g. "Reset energy counters". */
  action: string;
  onCancel: () => void;
  /** Called with the 5-minute danger-zone token after the password is verified. */
  onVerified: (dangerToken: string) => void;
}

/**
 * Asks for the danger-zone password and exchanges it for a short-lived token.
 * The backend requires that token on the action itself, so the check can no
 * longer be skipped by calling the endpoint directly.
 */
export default function DangerDialog({ action, onCancel, onVerified }: DangerDialogProps) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [verifying, setVerifying] = useState(false);
  const titleId = useId();
  const descId = useId();
  const inputId = useId();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return;
    setVerifying(true);
    setError("");
    try {
      const data = await apiJson<{ verified: boolean; dangerToken?: string }>("/api/auth/verify-danger", {
        method: "POST",
        body: { password },
      });
      if (!data.dangerToken) throw new Error("no token");
      onVerified(data.dangerToken);
    } catch (err) {
      setError(errorMessage(err, "Verification failed"));
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50" onClick={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="bg-surface rounded-xl shadow-2xl w-full max-w-sm mx-4 p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 mb-4 pb-3 border-b border-red-200">
          <div className="w-9 h-9 flex items-center justify-center rounded-full bg-red-100">
            <ShieldAlert size={18} className="text-red-600" aria-hidden="true" />
          </div>
          <div>
            <h2 id={titleId} className="text-sm font-bold text-slate-900">Danger Zone</h2>
            <p id={descId} className="text-xs text-slate-500">{action}</p>
          </div>
        </div>
        <form onSubmit={submit}>
          <label htmlFor={inputId} className="block text-xs text-slate-600 mb-2">
            Enter the danger-zone password to proceed.
          </label>
          <input
            id={inputId}
            type="password"
            autoFocus
            autoComplete="off"
            placeholder="Danger-zone password"
            value={password}
            onChange={(e) => { setPassword(e.target.value); setError(""); }}
            className="w-full text-sm border border-border rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-red-200 focus:border-red-400 mb-3"
          />
          {error && <p className="text-xs text-red-600 mb-3" role="alert">{error}</p>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="text-xs font-bold text-slate-600 px-4 py-2 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={verifying || !password}
              className="text-xs font-bold bg-red-600 text-white px-4 py-2 rounded-lg hover:bg-red-700 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {verifying ? "Verifying..." : "Confirm"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
