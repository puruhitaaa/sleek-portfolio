"use client";

import { useSession } from "@/lib/auth-client";
import ProjectFilters from "./ProjectFilters";
import ProjectFormDialog from "./ProjectFormDialog";

export default function ProjectHeader() {
  const { data: authData } = useSession();
  const isAdmin = Boolean(
    authData?.session && authData?.user?.role === "admin",
  );

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <ProjectFilters />
      {isAdmin ? <ProjectFormDialog mode="create" /> : null}
    </div>
  );
}
