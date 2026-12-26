import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/adminGuard";
import Reports from "@/components/Reports";
export default async function Page() {
  if (!(await requireAdmin())) redirect("/login");
  return <Reports />;
}
