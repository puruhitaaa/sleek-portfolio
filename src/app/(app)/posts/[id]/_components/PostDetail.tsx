import { format } from "date-fns";

type PostDetailProps = {
  title: string;
  contentHtml: string;
  createdAt: Date;
};

export function PostDetail({ title, contentHtml, createdAt }: PostDetailProps) {
  return (
    <article className="space-y-6 rounded-lg border border-border bg-card p-5 text-card-foreground sm:p-7">
      <header className="flex flex-col gap-2 border-b border-border pb-4 sm:flex-row sm:items-baseline sm:justify-between">
        <h1 className="text-2xl font-medium tracking-tight text-foreground">
          {title}
        </h1>
        <time className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
          {format(createdAt, "MMM d, yyyy")}
        </time>
      </header>
      <div
        className="article-prose"
        dangerouslySetInnerHTML={{ __html: contentHtml }}
      />
    </article>
  );
}
