"use client";

import CommentFormDialog from "./CommentFormDialog";
import { useSession } from "@/lib/auth-client";

function CommentHeader() {
  const { data: authData } = useSession();

  return (
    <div className="flex items-center justify-between gap-4">
      <h1 className="text-2xl font-medium tracking-tight text-foreground">
        Guestbook ~
      </h1>
      {authData?.session ? <CommentFormDialog /> : null}
    </div>
  );
}

export default CommentHeader;
