import ConfirmEmail from "@/components/ConfirmEmail";
import ToastContainer from "@/components/ui/Toast";
import { AuthProvider } from "@/lib/context/AuthContext";
import { getMeProfile } from "@/lib/session";

/**
 * Server component: resolves the session once per request and seeds the
 * client AuthProvider with the profile, so dashboard pages render content
 * on first paint instead of blocking on a client-side /api/me round-trip.
 */
export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const initialProfile = await getMeProfile();
  if (initialProfile?.must_confirm_email) return <ConfirmEmail email={initialProfile.email} />;

  return (
    <AuthProvider initialProfile={initialProfile}>
      {children}
      <ToastContainer />
    </AuthProvider>
  );
}
