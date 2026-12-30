import { db } from "@/lib/db";
import PostsBoard from "@/components/backoffice/PostsBoard";

export const dynamic = "force-dynamic";

export default async function PostsPage() {
  const [posts, councillors] = await Promise.all([
    db.socialPost.findMany({
      orderBy: { updatedAt: "desc" },
      take: 50,
    }),
    db.councillor.findMany({
      where: { active: true },
      select: { id: true, name: true },
    }),
  ]);

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
      <h1 className="text-2xl font-bold text-slate-900">Poist shóisialta</h1>
      <p className="mt-1 text-sm text-slate-600">
        Social planner. Tracks approval and published status only. The app does
        not post. Nextdoor drafts must be plain text with a single hyphen.
      </p>
      <PostsBoard
        posts={posts.map((post) => ({
          ...post,
          publishDate: post.publishDate?.toISOString() ?? null,
          eventDate: post.eventDate?.toISOString() ?? null,
          createdAt: post.createdAt.toISOString(),
        }))}
        councillors={councillors}
      />
    </main>
  );
}
