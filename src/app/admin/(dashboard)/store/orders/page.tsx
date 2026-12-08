export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { OrdersDesk } from "@/components/admin/store/OrdersDesk";
import { requireAdminSession } from "@/lib/api-auth";

export default async function StoreOrdersPage() {
  const { session, error } = await requireAdminSession();
  if (error || !session) {
    redirect("/admin/login");
  }

  return <OrdersDesk />;
}
