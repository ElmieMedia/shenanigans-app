import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/adminGuard";
import Websites from "@/components/Websites";
export default async function Page() {
  if (!(await requireAdmin())) redirect("/login");
  return <Websites />;
}
