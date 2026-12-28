import WaitingActions from "@/components/WaitingActions";

export default function GuardLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <WaitingActions />
    </>
  );
}
