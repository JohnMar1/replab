import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { BrandLink } from "@/components/ui/logo";

export default function NotFound() {
  return (
    <div className="grid min-h-dvh place-items-center px-5 py-12">
      <div className="max-w-md text-center">
        <div className="mb-6 flex justify-center">
          <BrandLink />
        </div>
        <p className="eyebrow">404</p>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight">Page not found</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          The page you were looking for does not exist or has moved.
        </p>
        <Link href="/" className={buttonVariants({ variant: "primary" }) + " mt-6"}>
          Back to RepLab
        </Link>
      </div>
    </div>
  );
}
