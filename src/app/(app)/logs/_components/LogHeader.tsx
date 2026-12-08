"use client";

import LogFormDialog from "./LogFormDialog";
import LogFilters from "./LogFilters";
import { useSession } from "@/lib/auth-client";

export default function LogHeader() {
  const { data: authData } = useSession();
  const isAdmin = Boolean(
    authData?.session && authData?.user?.role === "admin",
  );

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <LogFilters />
      {isAdmin ? <LogFormDialog mode="create" /> : null}
    </div>
  );
}
