import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import { formatDate } from "@/lib/hostel-time";

let transporter: Transporter | null = null;

function getTransporter() {
  if (!transporter) {
    const host = process.env.SMTP_HOST;
    const port = parseInt(process.env.SMTP_PORT || "587", 10);
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASSWORD;

    if (!host || !user || !pass) {
      console.warn("SMTP not configured, emails will be skipped");
      return null;
    }

    transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
      // Someone is waiting for the page; do not hang on a dead mail server.
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
  }
  return transporter;
}

/** Names are typed by users, so they must never be read as HTML. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const FROM_EMAIL = process.env.SMTP_USER || "noreply@viflow.app";

export async function sendInvitationEmail({
  visitorEmail,
  visitorName,
  residentName,
  roomNumber,
  block,
  visitStart,
  visitEnd,
  invitationId,
}: {
  visitorEmail: string;
  visitorName: string;
  residentName: string;
  roomNumber: string;
  block: string;
  visitStart: string;
  visitEnd: string;
  invitationId: string;
}) {
  const transport = getTransporter();
  if (!transport) {
    console.warn("SMTP not configured, skipping invitation email");
    return { error: new Error("SMTP not configured") };
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  const inviteUrl = `${appUrl}/invite/${encodeURIComponent(invitationId)}`;

  const html = `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff;">
      <div style="background: #12294A; padding: 30px; text-align: center;">
        <h1 style="color: #F6F9FE; margin: 0; font-size: 24px;">ViFlow Invitation</h1>
      </div>
      <div style="padding: 30px;">
        <p style="color: #333; font-size: 16px;">Hi <strong>${escapeHtml(visitorName)}</strong>,</p>
        <p style="color: #333; font-size: 16px;">
          <strong>${escapeHtml(residentName)}</strong> has invited you to visit them at their hostel.
        </p>
        <div style="background: #F6F9FE; padding: 20px; border-radius: 8px; margin: 20px 0;">
          <p style="margin: 8px 0; color: #12294A;"><strong>Room:</strong> Block ${escapeHtml(block)} — Room ${escapeHtml(roomNumber)}</p>
          <p style="margin: 8px 0; color: #12294A;"><strong>Valid From:</strong> ${formatDate(visitStart)}</p>
          ${visitEnd ? `<p style="margin: 8px 0; color: #12294A;"><strong>Valid Until:</strong> ${formatDate(visitEnd)}</p>` : ""}
        </div>
        <p style="color: #666; font-size: 14px;">Click the button below to accept the invitation and complete your details. You will receive your visit code after registration.</p>
        <div style="text-align: center; margin: 30px 0;">
          <a href="${inviteUrl}" style="display: inline-block; background: #12294A; color: #F6F9FE; padding: 14px 28px; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 14px;">
            Accept Invitation
          </a>
        </div>
        <p style="color: #999; font-size: 12px; margin-top: 30px; border-top: 1px solid #eee; padding-top: 15px;">
          This invitation will expire${visitEnd ? ` on ${formatDate(visitEnd)}` : ""}. If you did not expect this invitation, please ignore this email.
        </p>
      </div>
    </div>
  `;

  try {
    await transport.sendMail({
      from: `"ViFlow" <${FROM_EMAIL}>`,
      to: visitorEmail,
      subject: `You've been invited to visit ${residentName}`,
      html,
    });
    return { error: null };
  } catch (err) {
    console.error("Failed to send invitation email:", err);
    return { error: err };
  }
}

export async function sendPasswordResetEmail(to: string, resetUrl: string) {
  const transport = getTransporter();
  if (!transport) {
    console.warn("SMTP not configured, skipping password reset email");
    return { error: new Error("SMTP not configured") };
  }

  try {
    await transport.sendMail({
      from: `"ViFlow" <${FROM_EMAIL}>`,
      to,
      subject: "Reset your ViFlow password",
      html: `
        <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: #12294A; padding: 20px; text-align: center;">
            <h1 style="color: #F6F9FE; margin: 0; font-size: 20px;">ViFlow</h1>
          </div>
          <div style="padding: 30px;">
            <h2 style="color: #12294A;">Password reset</h2>
            <p style="color: #333;">Hi,</p>
            <p style="color: #333;">We received a request to reset your password. The link below is valid for 1 hour and can be used once.</p>
            <div style="text-align: center; margin: 30px 0;">
              <a href="${resetUrl}" style="display: inline-block; background: #12294A; color: #F6F9FE; padding: 14px 28px; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 14px;">
                Set a new password
              </a>
            </div>
            <p style="color: #999; font-size: 12px;">If you did not request this, you can safely ignore this email.</p>
          </div>
        </div>
      `,
    });
    return { error: null };
  } catch (err) {
    console.error("Failed to send password reset email:", err);
    return { error: err };
  }
}

export async function sendConfirmationEmail(to: string, code: string) {
  const transport = getTransporter();
  if (!transport) {
    console.warn("SMTP not configured, skipping confirmation email");
    return { error: new Error("SMTP not configured") };
  }

  try {
    await transport.sendMail({
      from: `"ViFlow" <${FROM_EMAIL}>`,
      to,
      subject: `${code} is your ViFlow code`,
      html: `
        <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: #12294A; padding: 20px; text-align: center;">
            <h1 style="color: #F6F9FE; margin: 0; font-size: 20px;">ViFlow</h1>
          </div>
          <div style="padding: 30px;">
            <h2 style="color: #12294A;">Confirm your email</h2>
            <p style="color: #333;">Hi,</p>
            <p style="color: #333;">Type this code in ViFlow to confirm your email address. It works for 30 minutes.</p>
            <p style="text-align: center; margin: 30px 0; color: #12294A; font-size: 32px; font-weight: 700; letter-spacing: 8px;">${code}</p>
            <p style="color: #999; font-size: 12px;">If you did not sign up for ViFlow, ignore this email and do not share the code.</p>
          </div>
        </div>
      `,
    });
    return { error: null };
  } catch (err) {
    console.error("Failed to send confirmation email:", err);
    return { error: err };
  }
}
