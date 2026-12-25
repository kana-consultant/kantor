import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";

import { SpotlightDialog, useSpotRect } from "@/components/guide/spotlight";
import { Button } from "@/components/ui/button";
import { findSpot, type SpotRect } from "@/lib/find-spot";
import type { Guide, GuideStep } from "@/lib/guides";
import { cn } from "@/lib/utils";
import { useGuideStore } from "@/stores/guide-store";

const LOAD_TIMEOUT = 6_000;

/** Opens the guide's page, waits until it has loaded, then walks through the
 *  parts that are really there. */
export function GuideSteps({ guide }: { guide: Guide }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const close = useGuideStore((state) => state.close);
  const [ready, setReady] = useState<{ steps: GuideStep[]; href: string } | null>(null);
  const href = useRouterState({ select: (state) => state.location.href });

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
      const steps = isOnPage() ? guide.steps.filter((step) => findSpot(step.spot)) : [];
      if (steps.length > 0) {
        setReady({ steps, href: window.location.pathname + window.location.search });
      } else {
        close();
      }
    }, 120);
    return () => window.clearInterval(timer);
  }, [close, guide, navigate, queryClient]);

  // The browser's back button leaves the page the guide is about.
  const hasLeft = ready !== null && href.split("#")[0] !== ready.href;
  useEffect(() => {
    if (hasLeft) {
      close();
    }
  }, [close, hasLeft]);

  return ready && !hasLeft ? <GuideStepCard guide={guide} steps={ready.steps} /> : null;
}

function GuideStepCard({ guide, steps }: { guide: Guide; steps: GuideStep[] }) {
  const close = useGuideStore((state) => state.close);
  const openList = useGuideStore((state) => state.openList);
  const [index, setIndex] = useState(0);
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const nextRef = useRef<HTMLButtonElement | null>(null);
  const step = steps[index]!;
  const rect = useSpotRect(step.spot);
  const isLast = index === steps.length - 1;

  useLayoutEffect(() => {
    const card = cardRef.current;
    if (card) {
      setPosition(placeCard(rect, card.offsetWidth, card.offsetHeight));
    }
  }, [index, rect]);

  const goTo = (target: number) => setIndex(Math.min(Math.max(target, 0), steps.length - 1));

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
          "absolute left-0 top-0 w-[min(360px,calc(100vw-1.5rem))] rounded-2xl border border-border bg-surface shadow-lg motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out",
          !position && "invisible",
        )}
        ref={cardRef}
        style={position ? { transform: `translate(${position.x}px, ${position.y}px)` } : undefined}
      >
        <div className="flex items-start gap-2 pl-5 pr-2 pt-3">
          <p className="min-w-0 flex-1 pt-1.5 text-xs text-text-secondary">
            Panduan {guide.label}, langkah {index + 1} dari {steps.length}
          </p>
          <Button aria-label="Tutup panduan" onClick={close} size="icon" variant="ghost">
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div aria-live="polite" className="px-5 pb-4">
          <h2 className="text-base font-semibold" id="guide-step-title">
            {step.title}
          </h2>
          <p className="mt-1 text-pretty text-sm text-text-secondary">{step.body}</p>
        </div>
        <div className="flex items-center gap-1 border-t border-border px-3 py-3">
          <Button className="mr-auto" onClick={openList} variant="ghost">
            Panduan lain
          </Button>
          {index > 0 ? (
            <Button onClick={() => goTo(index - 1)} variant="outline">
              Kembali
            </Button>
          ) : null}
          <Button onClick={() => (isLast ? close() : goTo(index + 1))} ref={nextRef}>
            {isLast ? "Selesai" : "Berikutnya"}
          </Button>
        </div>
      </div>
    </SpotlightDialog>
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
