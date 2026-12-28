"use client";

import { useEffect, useState } from "react";

export interface ToastItem {
  id: string;
  message: string;
  type: "success" | "error" | "info";
  leaving?: boolean;
}

let toastListeners: ((toasts: ToastItem[]) => void)[] = [];
let toastState: ToastItem[] = [];

function notifyListeners() {
  toastListeners.forEach((fn) => fn([...toastState]));
}

export function dismissToast(id: string) {
  if (!toastState.some((t) => t.id === id && !t.leaving)) return;
  toastState = toastState.map((t) => (t.id === id ? { ...t, leaving: true } : t));
  notifyListeners();
  setTimeout(() => {
    toastState = toastState.filter((t) => t.id !== id);
    notifyListeners();
  }, 250);
}

export function showToast(message: string, type: ToastItem["type"] = "info") {
  const id = Math.random().toString(36).slice(2);
  toastState = [...toastState, { id, message, type }];
  notifyListeners();
  setTimeout(() => dismissToast(id), 3000);
}

export default function ToastContainer() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    toastListeners.push(setToasts);
    return () => { toastListeners = toastListeners.filter((fn) => fn !== setToasts); };
  }, []);

  // Always rendered: screen readers only announce changes inside an existing region.
  return (
    <div className="fixed bottom-20 right-4 z-50 flex flex-col gap-2 md:bottom-4" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`glass-strong flex max-w-sm items-start gap-3 rounded-card px-4 py-3 text-sm font-medium text-ink shadow-lg ${
            t.leaving ? "animate-toast-out" : "animate-toast-in"
          }`}
        >
          <span
            className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
              t.type === "success" ? "bg-sage" : t.type === "error" ? "bg-red-500" : "bg-azure"
            }`}
            aria-hidden="true"
          />
          <span className={`flex-1 ${t.type === "error" ? "text-red-600 dark:text-red-400" : ""}`}>
            {t.message}
          </span>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => dismissToast(t.id)}
            className="focus-ring -m-1 rounded-sm p-1 text-ink/40 hover:text-ink"
          >
            <svg width="14" height="14" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="M15 5L5 15M5 5l10 10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      ))}
    </div>
  );
}
