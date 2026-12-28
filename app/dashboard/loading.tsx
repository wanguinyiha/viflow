import { SkeletonCard, SkeletonLine } from "@/components/ui/Skeleton";

/**
 * Shown while a dashboard route streams in (client navigation). Gives an
 * immediate visual response instead of a blank frame.
 */
export default function DashboardLoading() {
  return (
    <div className="min-h-screen bg-paper px-6 py-10 md:px-12 md:py-14">
      <SkeletonLine className="h-9 w-64" />
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <SkeletonCard key={i} />
        ))}
      </div>
      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <SkeletonCard />
        <SkeletonCard />
      </div>
    </div>
  );
}
