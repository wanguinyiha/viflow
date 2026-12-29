import { formatDate } from "@/lib/hostel-time";

export interface InviteToShare {
  id: string;
  visit_code: string;
  visit_start: string;
  visitor_name?: string | null;
}

/** The message a resident sends to their visitor, by WhatsApp or any other way. */
export function inviteMessage(invitation: InviteToShare, origin: string): string {
  const name = invitation.visitor_name?.trim().split(/\s+/)[0];
  return [
    `Hi${name ? ` ${name}` : ""}, you are invited to visit me on ${formatDate(invitation.visit_start)}.`,
    `1. Register before you come: ${origin}/invite/${invitation.id}`,
    `2. Show this code to the guard: ${invitation.visit_code}`,
  ].join("\n");
}

/** Opens WhatsApp with the message ready; the resident picks the contact. */
export function whatsAppLink(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}
