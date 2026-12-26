import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/adminGuard";
import Clients from "@/components/Clients";
export default async function Page() {
  if (!(await requireAdmin())) redirect("/login");
  return <Clients />;
}
