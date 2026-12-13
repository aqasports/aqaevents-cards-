export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { DeliveryDesk } from "@/components/admin/store/DeliveryDesk";
import { requireAdminSession } from "@/lib/api-auth";

export default async function StoreDeliveryPage() {
  const { session, error } = await requireAdminSession();
  if (error || !session) {
    redirect("/admin/login");
  }

  // The routes check the role again: this only decides which buttons are shown.
  return <DeliveryDesk canEdit={session.user.role === "super_admin"} />;
}
