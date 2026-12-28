import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-paper px-6 text-center">
      <div className="max-w-md">
        <h1 className="font-display text-6xl italic text-ink">404</h1>
        <p className="mt-4 font-display text-xl text-ink">Page Not Found</p>
        <p className="mt-2 text-sm text-ink/50">The page you&apos;re looking for doesn&apos;t exist.</p>
        <Link
          href="/"
          className="focus-ring mt-8 inline-block rounded-card bg-navy px-6 py-3 text-sm font-medium text-on-navy hover:bg-navy-light"
        >
          Return Home
        </Link>
      </div>
    </div>
  );
}
