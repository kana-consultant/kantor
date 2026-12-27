import { useId, useState, type InputHTMLAttributes, type ReactNode, type Ref } from "react";
import { Eye, EyeOff } from "lucide-react";

import { Facade } from "@/components/auth/facade";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface AuthShellProps {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  /** One line under the form, such as the way to the other auth page. */
  footer?: ReactNode;
}

/** Sign-in and account pages: the same sheet as inside the app, set against
 *  the KANTOR building at night. */
export function AuthShell({ title, description, children, footer }: AuthShellProps) {
  return (
    <div className="flex min-h-dvh flex-col bg-[#0d0f16] lg:flex-row lg:p-2" data-module="ops">
      <div className="relative flex h-28 shrink-0 items-center overflow-hidden px-6 lg:h-auto lg:w-[42%] lg:flex-col lg:items-stretch lg:px-10 lg:py-9">
        <div className="relative z-10 flex items-center gap-2.5 lg:mb-10">
          <img alt="" className="h-9 w-9 rounded-lg object-contain" src="/logo-dark.png" />
          <span className="text-xl font-semibold leading-none tracking-[-0.03em] text-white">KANTOR</span>
        </div>
        <div className="absolute inset-y-0 right-0 w-1/2 py-2 lg:hidden">
          <Facade showLetter={false} />
        </div>
        {/* The canvas is taken out of the flow: in it, its own height would
            stretch the page, and the page would stretch the canvas again. */}
        <div className="relative hidden min-h-0 flex-1 lg:block">
          <Facade className="absolute inset-0" />
        </div>
        <p className="hidden max-w-[34ch] text-pretty text-lg leading-snug text-white/80 lg:mt-10 lg:block">
          Operasional, HRIS, dan marketing kantor dalam satu tempat.
        </p>
      </div>

      <main className="flex flex-1 flex-col rounded-t-2xl bg-surface px-6 py-10 lg:items-center lg:justify-center lg:rounded-xl lg:px-10">
        <div className="mx-auto w-full max-w-[22.5rem]">
          <h1 className="text-2xl font-semibold text-text-primary">{title}</h1>
          {description ? <p className="mt-1.5 text-pretty text-sm text-text-secondary">{description}</p> : null}
          <div className="mt-7">{children}</div>
          {footer ? <p className="mt-6 text-sm text-text-secondary">{footer}</p> : null}
        </div>
      </main>
    </div>
  );
}

interface AuthFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  /** Sits on the label line, such as "Lupa kata sandi?". */
  aside?: ReactNode;
  ref?: Ref<HTMLInputElement>;
}

export function AuthField({ label, error, aside, id, type, className, ref, ...props }: AuthFieldProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const errorId = `${fieldId}-error`;
  const isPassword = type === "password";
  const [isVisible, setIsVisible] = useState(false);

  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <label className="text-sm font-medium text-text-primary" htmlFor={fieldId}>
          {label}
        </label>
        {aside}
      </div>
      <div className="relative">
        <Input
          {...props}
          aria-describedby={error ? errorId : undefined}
          aria-invalid={error ? true : undefined}
          className={cn("h-10", isPassword && "pr-11", error && "border-error", className)}
          id={fieldId}
          ref={ref}
          type={isPassword && isVisible ? "text" : type}
        />
        {isPassword ? (
          <button
            aria-label={isVisible ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
            aria-pressed={isVisible}
            className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-text-tertiary transition-colors hover:text-text-primary focus-visible:shadow-focus focus-visible:outline-none"
            onClick={() => setIsVisible((current) => !current)}
            type="button"
          >
            {isVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        ) : null}
      </div>
      {error ? (
        <p className="mt-1.5 text-sm text-error" id={errorId}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

const noticeTones = {
  error: "bg-error-light text-error-strong",
  warning: "bg-warning-light text-text-primary",
  success: "bg-success-light text-text-primary",
  neutral: "bg-surface-muted text-text-secondary",
} as const;

export function AuthNotice({ tone, children }: { tone: keyof typeof noticeTones; children: ReactNode }) {
  return (
    <div className={cn("rounded-lg px-3.5 py-3 text-sm", noticeTones[tone])} role={tone === "error" ? "alert" : "status"}>
      {children}
    </div>
  );
}

export const authLinkClass =
  "rounded font-medium text-module underline-offset-4 hover:underline focus-visible:shadow-focus focus-visible:outline-none";
