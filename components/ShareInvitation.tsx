"use client";

import { useState, useSyncExternalStore } from "react";
import { inviteMessage, whatsAppLink, type InviteToShare } from "@/lib/invite-message";

const never = () => () => {};

/** The visit code and link of an invitation, ready to be sent to the visitor. */
export default function ShareInvitation({ invitation }: { invitation: InviteToShare }) {
  const origin = useSyncExternalStore(never, () => window.location.origin, () => "");
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const message = inviteMessage(invitation, origin);

  async function copy() {
    try {
      await navigator.clipboard.writeText(message);
      setCopied("yes");
    } catch {
      // Not allowed by the browser: the message is on the page to copy by hand.
      setCopied("failed");
    }
  }

  return (
    <section aria-label="Send to your visitor" className="rounded-card border border-ink/15 bg-paper-dim p-6">
      <p className="text-sm text-ink/65">Visit code</p>
      <p className="mt-1 font-mono text-3xl font-bold tracking-wider text-ink">{invitation.visit_code}</p>
      <p className="mt-4 whitespace-pre-line break-words rounded-card border border-ink/10 bg-paper p-4 text-sm text-ink">
        {message}
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={copy}
          className="focus-ring rounded-card bg-azure px-5 py-2.5 text-sm font-medium text-on-navy hover:bg-azure-strong"
        >
          {copied === "yes" ? "Copied" : "Copy code & link for WhatsApp"}
        </button>
        <a
          href={whatsAppLink(message)}
          target="_blank"
          rel="noopener noreferrer"
          className="focus-ring rounded-card border border-ink/20 px-5 py-2.5 text-sm font-medium text-ink hover:border-ink/40"
        >
          Open WhatsApp
        </a>
      </div>
      <p role="status" className="mt-2 text-sm text-ink/65">
        {copied === "yes" && "Paste it in a chat with your visitor."}
        {copied === "failed" && "Copying is blocked by this browser. Select the message above instead."}
      </p>
    </section>
  );
}
