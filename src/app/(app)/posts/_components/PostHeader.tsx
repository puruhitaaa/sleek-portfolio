"use client";

import PostFilters from "./PostFilters";
import PostFormDialog from "./PostFormDialog";
import { useSession } from "@/lib/auth-client";

export default function PostHeader() {
  const { data: authData } = useSession();
  const isAdmin = Boolean(
    authData?.session && authData?.user?.role === "admin",
  );

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <PostFilters />
      {isAdmin ? <PostFormDialog mode="create" /> : null}
    </div>
  );
}
