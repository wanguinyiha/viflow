import WaitingActions from "@/components/WaitingActions";
import { requirePage } from "@/lib/page-access";

export default async function GuardLayout({ children }: { children: React.ReactNode }) {
  await requirePage("guard");
  return (
    <>
      {children}
      <WaitingActions />
    </>
  );
}
