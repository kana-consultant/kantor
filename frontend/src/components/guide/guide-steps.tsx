import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";

import { SpotlightDialog, useSpotRect } from "@/components/guide/spotlight";
import { Button } from "@/components/ui/button";
import { closePanel, findSpot, openPanel, type SpotRect } from "@/lib/find-spot";
import type { Guide, GuideStep, Spot } from "@/lib/guides";
import { cn } from "@/lib/utils";
import { useGuideStore } from "@/stores/guide-store";

const LOAD_TIMEOUT = 6_000;

/** Which page, and which tab of it, a guide is about. */
function pageKey(pathname: string, search: string) {
  return `${pathname}?${new URLSearchParams(search).get("view") ?? ""}`;
}

/** The steps whose part is on the page. A step inside a form counts when the
 *  button that opens the form is there. */
function availableSteps({ steps, practice }: Guide): GuideStep[] {
  const available = steps.filter((step) => findSpot(step.opens ?? step.spot));
  return practice && available.length > 0 && findSpot(practice.opens)
    ? [...available, { spot: practice.opens, title: "Giliranmu", body: practice.body }]
    : available;
}

/** Opens the guide's page, waits until it has loaded, then walks through the
 *  parts that are really there. */
export function GuideSteps({ guide }: { guide: Guide }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const close = useGuideStore((state) => state.close);
  const [ready, setReady] = useState<{ steps: GuideStep[]; key: string } | null>(null);
  const key = useRouterState({ select: (state) => pageKey(state.location.pathname, state.location.searchStr) });

  useEffect(() => {
    const isOnPage = () => !guide.page || window.location.pathname === guide.page;
    if (!isOnPage()) {
      void navigate({ to: guide.page });
    }

    const startedAt = Date.now();
    let settledChecks = 0;
    const timer = window.setInterval(() => {
      const isLoading =
        !isOnPage() ||
        !document.querySelector('#konten [data-spot="header"]') ||
        document.querySelector("#konten .animate-pulse") !== null ||
        queryClient.isFetching({ predicate: (query) => query.state.status === "pending" }) > 0;
      // Twice in a row: one answer often starts the next request.
      settledChecks = isLoading ? 0 : settledChecks + 1;
      if (settledChecks < 2 && Date.now() - startedAt < LOAD_TIMEOUT) {
        return;
      }
      window.clearInterval(timer);
      const steps = isOnPage() ? availableSteps(guide) : [];
      if (steps.length > 0) {
        setReady({ steps, key: pageKey(window.location.pathname, window.location.search) });
      } else {
        close();
      }
    }, 120);
    return () => window.clearInterval(timer);
  }, [close, guide, navigate, queryClient]);

  // The browser's back button leaves the page the guide is about.
  const hasLeft = ready !== null && key !== ready.key;
  useEffect(() => {
    if (hasLeft) {
      close();
    }
  }, [close, hasLeft]);

  return ready && !hasLeft ? <GuideStepCard guide={guide} steps={ready.steps} /> : null;
}

/** Keeps the form a step is about open, and closes it again after the last step
 *  about it. The guide only looks: it never fills in or saves anything. */
function useStepForm(opens: Spot | undefined) {
  const openedRef = useRef<Spot | null>(null);

  const closeForm = useCallback(() => {
    if (openedRef.current) {
      openedRef.current = null;
      closePanel();
    }
  }, []);

  useLayoutEffect(() => {
    if (openedRef.current === (opens ?? null) && (!opens || openPanel())) {
      return;
    }
    closeForm();
    if (opens) {
      openedRef.current = opens;
      findSpot(opens)?.click();
    }
  }, [closeForm, opens]);

  useEffect(() => closeForm, [closeForm]);
}

function GuideStepCard({ guide, steps }: { guide: Guide; steps: GuideStep[] }) {
  const close = useGuideStore((state) => state.close);
  const openList = useGuideStore((state) => state.openList);
  const [index, setIndex] = useState(0);
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const nextRef = useRef<HTMLButtonElement | null>(null);
  const step = steps[index]!;
  useStepForm(step.opens);
  const rect = useSpotRect(step.spot, { inPanel: step.opens !== undefined });
  const isLast = index === steps.length - 1;
  const practiceButton = isLast && guide.practice?.opens === step.spot ? step.spot : null;

  useLayoutEffect(() => {
    const card = cardRef.current;
    if (card) {
      setPosition(placeCard(rect, card.offsetWidth, card.offsetHeight));
    }
  }, [index, rect]);

  const goTo = (target: number) => setIndex(Math.min(Math.max(target, 0), steps.length - 1));

  const startPractice = (button: Spot) => {
    close();
    // After the guide has let go of the page, so the form gets the focus.
    window.setTimeout(() => findSpot(button)?.click(), 0);
  };

  return (
    <SpotlightDialog
      initialFocusRef={nextRef}
      labelledBy="guide-step-title"
      onClose={close}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight") {
          goTo(index + 1);
        } else if (event.key === "ArrowLeft") {
          goTo(index - 1);
        }
      }}
      rect={rect}
      stepKey={index}
    >
      <div
        className={cn(
          "absolute left-0 top-0 flex max-h-[calc(100dvh-1.5rem)] w-[min(400px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-lg motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out",
          !position && "invisible",
        )}
        ref={cardRef}
        style={position ? { transform: `translate(${position.x}px, ${position.y}px)` } : undefined}
      >
        <div aria-hidden="true" className="h-1 shrink-0 bg-surface-muted">
          <div
            className="h-full origin-left bg-lamp motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out"
            style={{ transform: `scaleX(${(index + 1) / steps.length})` }}
          />
        </div>
        <div className="flex items-start gap-2 pl-5 pr-2 pt-2">
          <p className="min-w-0 flex-1 pt-1.5 text-xs text-text-secondary">
            Panduan {guide.label}, langkah {index + 1} dari {steps.length}
          </p>
          <Button aria-label="Tutup panduan" onClick={close} size="icon" variant="ghost">
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div aria-live="polite" className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">
          <h2 className="text-base font-semibold" id="guide-step-title">
            {step.title}
          </h2>
          <StepText step={step} />
        </div>
        <div className="flex items-center gap-1 border-t border-border px-3 py-3">
          {index > 0 ? (
            <Button className="mr-auto" onClick={() => goTo(index - 1)} variant="ghost">
              Kembali
            </Button>
          ) : (
            <Button className="mr-auto" onClick={openList} variant="ghost">
              Panduan lain
            </Button>
          )}
          {practiceButton ? (
            <Button onClick={close} variant="outline">
              Nanti saja
            </Button>
          ) : null}
          <Button
            onClick={() => (practiceButton ? startPractice(practiceButton) : isLast ? close() : goTo(index + 1))}
            ref={nextRef}
          >
            {practiceButton ? "Coba sekarang" : isLast ? "Selesai" : "Berikutnya"}
          </Button>
        </div>
      </div>
    </SpotlightDialog>
  );
}

function StepText({ step }: { step: GuideStep }) {
  return (
    <div className="mt-1 space-y-2.5 text-pretty text-sm text-text-secondary">
      <p>{step.body}</p>
      {step.order ? (
        <ol className="space-y-1.5">
          {step.order.map((item, itemIndex) => (
            <li className="flex gap-2.5" key={item}>
              <span
                aria-hidden="true"
                className="mt-px flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-surface-muted text-xs font-medium text-text-primary"
              >
                {itemIndex + 1}
              </span>
              <span>{item}</span>
            </li>
          ))}
        </ol>
      ) : null}
      {step.points ? (
        <ul className="space-y-1.5">
          {step.points.map(([term, meaning]) => (
            <li key={term}>
              <span className="font-medium text-text-primary">{term}:</span> {meaning}
            </li>
          ))}
        </ul>
      ) : null}
      {step.example ? (
        <p className="rounded-lg bg-surface-muted px-3 py-2">
          <span className="font-medium text-text-primary">Contoh:</span> {step.example}
        </p>
      ) : null}
    </div>
  );
}

/** Beside the lit part when there is room, otherwise over its lower corner. */
function placeCard(rect: SpotRect | null, width: number, height: number) {
  const gap = 12;
  const margin = 12;
  const maxX = window.innerWidth - width - margin;
  const maxY = window.innerHeight - height - margin;
  const clamp = (value: number, max: number) => Math.max(margin, Math.min(value, max));

  if (!rect) {
    return { x: clamp((window.innerWidth - width) / 2, maxX), y: clamp((window.innerHeight - height) / 2, maxY) };
  }

  // Line up with the side of the page the part is on.
  const isRight = rect.x + rect.width / 2 > window.innerWidth / 2 && rect.width < window.innerWidth / 2;
  const x = clamp(isRight ? rect.x + rect.width - width : rect.x, maxX);
  if (rect.y + rect.height + gap <= maxY) {
    return { x, y: rect.y + rect.height + gap };
  }
  if (rect.y - gap - height >= margin) {
    return { x, y: rect.y - gap - height };
  }
  if (rect.x + rect.width + gap <= maxX) {
    return { x: rect.x + rect.width + gap, y: clamp(rect.y, maxY) };
  }
  if (rect.x - gap - width >= margin) {
    return { x: rect.x - gap - width, y: clamp(rect.y, maxY) };
  }
  return { x: clamp(rect.x + rect.width - width - margin, maxX), y: maxY };
}
