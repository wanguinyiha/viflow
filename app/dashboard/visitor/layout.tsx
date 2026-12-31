import { requirePage } from "@/lib/page-access";

export default async function VisitorLayout({ children }: { children: React.ReactNode }) {
  await requirePage("visitor");
  return children;
}
