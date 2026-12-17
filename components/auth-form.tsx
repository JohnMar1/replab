"use client";

import Link from "next/link";
import { useActionState } from "react";
import { CircleAlert } from "lucide-react";
import { signInAction, signUpAction, type AuthFormState } from "@/app/actions/auth";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

interface AuthFormProps {
  mode: "sign-in" | "sign-up";
  next?: string;
}

const initialState: AuthFormState = { error: null };

export function AuthForm({ mode, next }: AuthFormProps) {
  const action = mode === "sign-in" ? signInAction : signUpAction;
  const [state, formAction, pending] = useActionState(action, initialState);
  const isSignUp = mode === "sign-up";

  return (
    <form action={formAction} className="grid gap-4" noValidate={false}>
      {state.error ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2.5 text-sm text-danger"
        >
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>{state.error}</span>
        </p>
      ) : null}

      {isSignUp ? (
        <label className="field-label">
          Name
          <input
            className="field-input"
            name="name"
            type="text"
            autoComplete="name"
            required
            maxLength={80}
            placeholder="Alex Lifter"
          />
        </label>
      ) : null}

      <label className="field-label">
        Email
        <input
          className="field-input"
          name="email"
          type="email"
          autoComplete="email"
          required
          maxLength={254}
          placeholder="you@example.com"
        />
      </label>

      <label className="field-label">
        Password
        <input
          className="field-input"
          name="password"
          type="password"
          autoComplete={isSignUp ? "new-password" : "current-password"}
          required
          minLength={isSignUp ? 8 : 1}
          maxLength={128}
          placeholder={isSignUp ? "At least 8 characters" : "Your password"}
        />
      </label>

      {next ? <input type="hidden" name="next" value={next} /> : null}

      <Button type="submit" variant="primary" size="lg" disabled={pending} className="mt-1 w-full">
        {pending ? (
          <>
            <Spinner label={isSignUp ? "Creating account" : "Signing in"} className="text-accent-ink" />
            <span className="sr-only">{isSignUp ? "Creating account…" : "Signing in…"}</span>
          </>
        ) : (
          <span>{isSignUp ? "Create account" : "Sign in"}</span>
        )}
      </Button>

      <p className="text-center text-sm text-muted">
        {isSignUp ? (
          <>
            Already training with RepLab?{" "}
            <Link href="/sign-in" className="font-semibold text-accent underline-offset-4 hover:underline">
              Sign in
            </Link>
          </>
        ) : (
          <>
            New to RepLab?{" "}
            <Link href="/sign-up" className="font-semibold text-accent underline-offset-4 hover:underline">
              Create an account
            </Link>
          </>
        )}
      </p>
    </form>
  );
}
