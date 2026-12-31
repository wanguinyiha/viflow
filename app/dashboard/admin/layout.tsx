import { requirePage } from "@/lib/page-access";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requirePage("admin");
  return children;
}
