import { useRef } from "react";
import { Lightbulb, X } from "lucide-react";

import { SpotlightDialog } from "@/components/guide/spotlight";
import { Button } from "@/components/ui/button";
import { guideGroups } from "@/lib/guides";
import type { NavSection } from "@/lib/navigation";
import { useGuideStore } from "@/stores/guide-store";

const rowClass =
  "flex min-h-10 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-text-primary transition-colors hover:bg-surface-muted focus-visible:shadow-focus focus-visible:outline-none";

/** Every walkthrough the person can use, grouped like the menu. */
export function GuideList({ sections, hasNews }: { sections: NavSection[]; hasNews: boolean }) {
  const start = useGuideStore((state) => state.start);
  const openNews = useGuideStore((state) => state.openNews);
  const close = useGuideStore((state) => state.close);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  return (
    <SpotlightDialog initialFocusRef={closeRef} labelledBy="guide-list-title" onClose={close} onDimClick={close} rect={null}>
      <div className="absolute inset-x-3 bottom-3 flex max-h-[calc(100dvh-5.5rem)] flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-lg motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150 sm:bottom-auto sm:left-auto sm:right-4 sm:top-14 sm:w-[520px]">
        <div className="flex items-start gap-3 border-b border-border py-4 pl-5 pr-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold" id="guide-list-title">
              Semua panduan
            </h2>
            <p className="mt-0.5 text-sm text-text-secondary">Pilih satu, lalu kamu dipandu langsung di halamannya.</p>
          </div>
          <Button aria-label="Tutup" onClick={close} ref={closeRef} size="icon" variant="ghost">
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
          {hasNews ? (
            <button className={rowClass} onClick={openNews} type="button">
              <Lightbulb className="h-[18px] w-[18px] shrink-0 text-lamp" />
              Yang baru di KANTOR
            </button>
          ) : null}
          {guideGroups(sections).map((group) => (
            <section key={group.label}>
              <h3 className="px-3 pb-1 text-xs font-medium text-text-secondary">{group.label}</h3>
              <ul className="grid sm:grid-cols-2">
                {group.guides.map((guide) => {
                  const Icon = guide.icon;
                  return (
                    <li key={guide.id}>
                      <button className={rowClass} onClick={() => start(guide)} type="button">
                        <Icon className="h-[18px] w-[18px] shrink-0 text-text-tertiary" />
                        {guide.label}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </SpotlightDialog>
  );
}
