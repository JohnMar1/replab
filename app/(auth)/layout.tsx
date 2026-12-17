import { BrandLink } from "@/components/ui/logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="w-full max-w-sm animate-fade-rise">
        <div className="mb-8 flex justify-center">
          <BrandLink />
        </div>
        {children}
        <p className="mt-6 text-center text-xs leading-relaxed text-muted">
          RepLab stores your training data in your workspace. Context fields such as sleep and energy
          are optional and never required to log a workout.
        </p>
      </div>
    </div>
  );
}
