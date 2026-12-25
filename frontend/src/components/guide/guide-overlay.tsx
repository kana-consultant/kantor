import { useEffect, useMemo } from "react";
import { useRouterState } from "@tanstack/react-router";

import { GuideList } from "@/components/guide/guide-list";
import { GuideSteps } from "@/components/guide/guide-steps";
import { WhatsNewPanel } from "@/components/guide/whats-new-panel";
import { useNavigation } from "@/hooks/use-navigation";
import { todayNavItem } from "@/lib/navigation";
import { WHATS_NEW_VERSION, whatsNewPoints } from "@/lib/whats-new";
import { useAuthStore } from "@/stores/auth-store";
import { useGuideStore } from "@/stores/guide-store";

/** Everything the "Panduan" button opens: the walkthrough of a page, the list of
 *  all of them, and "Yang baru". That last one also opens by itself, once per
 *  version, on the first page after sign-in. */
export function GuideOverlay() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const userId = useAuthStore((state) => state.session?.user.id);
  const view = useGuideStore((state) => state.view);
  const seenVersion = useGuideStore((state) => (userId ? state.seenNews[userId] : undefined));
  const openNews = useGuideStore((state) => state.openNews);
  const markNewsSeen = useGuideStore((state) => state.markNewsSeen);
  const close = useGuideStore((state) => state.close);
  const sections = useNavigation();
  const points = useMemo(() => whatsNewPoints(sections), [sections]);

  // Only on that page: someone who follows a link to a task came to work on it.
  const shouldOpenNews =
    view === null &&
    Boolean(userId) &&
    seenVersion !== WHATS_NEW_VERSION &&
    points.length > 0 &&
    pathname === todayNavItem.to;

  useEffect(() => {
    if (!shouldOpenNews) {
      return undefined;
    }
    const timer = window.setTimeout(openNews, 600);
    return () => window.clearTimeout(timer);
  }, [openNews, shouldOpenNews]);

  // Leaving the app closes it, so the next person does not find it open.
  useEffect(() => close, [close]);

  if (view?.kind === "steps") {
    return <GuideSteps guide={view.guide} key={view.guide.id} />;
  }
  if (view?.kind === "list") {
    return <GuideList hasNews={points.length > 0} sections={sections} />;
  }
  if (view?.kind === "news" && points.length > 0) {
    return (
      <WhatsNewPanel
        onClose={() => {
          if (userId) {
            markNewsSeen(userId);
          }
          close();
        }}
        pathname={pathname}
        points={points}
      />
    );
  }
  return null;
}
