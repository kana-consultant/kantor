import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Bell, ChevronDown, CircleHelp, LogOut, Menu, Moon, Phone, Search, Sun, User, X } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";

import { ProtectedAvatar } from "@/components/shared/protected-avatar";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/use-auth";
import { useModuleTheme } from "@/hooks/use-module-theme";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/lib/date";
import { guideForLocation } from "@/lib/guides";
import {
  connectNotificationsStream,
  getUnreadNotificationsCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  notificationsKeys,
} from "@/services/notifications";
import { logout } from "@/services/auth";
import { getUserPhone, updateUserPhone, waKeys } from "@/services/wa-broadcast";
import { useSidebarStore } from "@/stores/sidebar-store";
import { toast } from "@/stores/toast-store";
import { useThemeStore } from "@/stores/theme-store";
import { useGuideStore } from "@/stores/guide-store";
import type { NotificationItem } from "@/types/notification";

function readBrowserNotificationPermission(): NotificationPermission {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "default";
  }
  return window.Notification.permission;
}

export function Topbar() {
  const queryClient = useQueryClient();
  const { breadcrumb, pathname } = useModuleTheme();
  const { isAuthenticated, user, roleLabels, roleSummary } = useAuth();
  const mode = useThemeStore((state) => state.mode);
  const toggleTheme = useThemeStore((state) => state.toggleMode);
  const setMode = useThemeStore((state) => state.setMode);
  const { setPaletteOpen, toggleMobileOpen } = useSidebarStore();
  const view = useRouterState({ select: (state) => (state.location.search as { view?: string }).view });
  const startGuide = useGuideStore((state) => state.start);
  const openGuideList = useGuideStore((state) => state.openList);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [phoneInput, setPhoneInput] = useState("");
  const [isEditingPhone, setIsEditingPhone] = useState(false);
  const [browserNotificationPermission, setBrowserNotificationPermission] = useState<NotificationPermission>(readBrowserNotificationPermission);
  const [isNotificationsStreamLive, setIsNotificationsStreamLive] = useState(false);
  const notificationsRef = useRef<HTMLDivElement | null>(null);
  const profileRef = useRef<HTMLDivElement | null>(null);
  const seenNotificationIdsRef = useRef<Set<string>>(new Set());

  const notificationsQuery = useQuery({
    queryKey: notificationsKeys.list({ page: 1, perPage: 8 }),
    queryFn: () => listNotifications({ page: 1, perPage: 8 }),
    refetchInterval: isNotificationsStreamLive ? false : 30_000,
  });

  const unreadCountQuery = useQuery({
    queryKey: notificationsKeys.unreadCount(),
    queryFn: getUnreadNotificationsCount,
    refetchInterval: isNotificationsStreamLive ? false : 30_000,
  });

  const markReadMutation = useMutation({
    mutationFn: markNotificationRead,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: notificationsKeys.all });
    },
  });

  const markAllMutation = useMutation({
    mutationFn: markAllNotificationsRead,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: notificationsKeys.all });
    },
  });

  const phoneQuery = useQuery({
    queryKey: waKeys.phone(),
    queryFn: getUserPhone,
  });

  const phoneUpdateMutation = useMutation({
    mutationFn: (phone: string | null) => updateUserPhone(phone),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: waKeys.phone() });
      setIsEditingPhone(false);
    },
  });

  const PageIcon = breadcrumb.icon;
  const unreadCount = unreadCountQuery.data?.unread_count ?? 0;
  const unreadLabel = useMemo(() => (unreadCount > 99 ? "99+" : String(unreadCount)), [unreadCount]);
  const notificationItems = useMemo(() => notificationsQuery.data?.items ?? [], [notificationsQuery.data?.items]);
  const browserNotificationsSupported = typeof window !== "undefined" && "Notification" in window;
  const notificationsPanelClasses =
    "z-30 overflow-hidden rounded-2xl border border-border bg-popover shadow-lg motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 motion-safe:duration-150 origin-top-right sm:absolute sm:right-0 sm:top-11 sm:w-[360px]";
  const profilePanelClasses =
    "z-30 overflow-hidden rounded-2xl border border-border bg-popover shadow-lg motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 motion-safe:duration-150 origin-top-right sm:absolute sm:right-0 sm:top-11 sm:w-[288px]";

  const handleLogout = () => {
    void logout().finally(() => {
      window.location.href = "/login";
    });
  };

  const handleNotificationClick = useEffectEvent((item: NotificationItem) => {
    if (!item.is_read) {
      markReadMutation.mutate(item.id);
    }

    setIsNotificationsOpen(false);

    const href = resolveNotificationHref(item);
    if (href) {
      window.location.assign(href);
    }
  });

  useEffect(() => {
    if (!browserNotificationsSupported) {
      return;
    }

    const syncPermission = () => {
      setBrowserNotificationPermission(readBrowserNotificationPermission());
    };

    syncPermission();
    window.addEventListener("focus", syncPermission);
    document.addEventListener("visibilitychange", syncPermission);

    return () => {
      window.removeEventListener("focus", syncPermission);
      document.removeEventListener("visibilitychange", syncPermission);
    };
  }, [browserNotificationsSupported]);

  useEffect(() => {
    if (!isAuthenticated) {
      return;
    }

    let cancelled = false;
    let reconnectTimer: number | null = null;
    let reconnectAttempt = 0;
    let controller: AbortController | null = null;

    const connect = () => {
      if (cancelled) {
        return;
      }

      controller = new AbortController();

      void connectNotificationsStream({
        signal: controller.signal,
        onOpen: () => {
          reconnectAttempt = 0;
          setIsNotificationsStreamLive(true);
        },
        onEvent: () => {
          reconnectAttempt = 0;
          void queryClient.invalidateQueries({ queryKey: notificationsKeys.all });
        },
      })
        .then(() => {
          setIsNotificationsStreamLive(false);
          if (cancelled || controller?.signal.aborted) {
            return;
          }

          reconnectTimer = window.setTimeout(connect, 1_000);
        })
        .catch((error) => {
          setIsNotificationsStreamLive(false);
          if (cancelled || controller?.signal.aborted) {
            return;
          }

          console.warn("Notifications stream disconnected", error);
          const delay = Math.min(30_000, 1_000 * 2 ** Math.min(reconnectAttempt, 5));
          reconnectAttempt += 1;
          reconnectTimer = window.setTimeout(connect, delay);
        });
    };

    connect();

    return () => {
      cancelled = true;
      setIsNotificationsStreamLive(false);
      controller?.abort();
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
    };
  }, [isAuthenticated, queryClient]);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (notificationsRef.current && !notificationsRef.current.contains(target)) {
        setIsNotificationsOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(target)) {
        setIsProfileOpen(false);
        setIsEditingPhone(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsNotificationsOpen(false);
        setIsProfileOpen(false);
        setIsEditingPhone(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  useEffect(() => {
    const seen = seenNotificationIdsRef.current;
    if (notificationItems.length === 0) {
      return;
    }
    if (seen.size === 0) {
      notificationItems.forEach((item) => seen.add(item.id));
      return;
    }

    const freshUnread = notificationItems.filter((item) => !item.is_read && !seen.has(item.id));
    notificationItems.forEach((item) => seen.add(item.id));

    if (
      freshUnread.length === 0 ||
      typeof window === "undefined" ||
      !("Notification" in window) ||
      browserNotificationPermission !== "granted" ||
      document.visibilityState !== "hidden"
    ) {
      return;
    }

    freshUnread.slice().reverse().forEach((item) => {
      const notification = new window.Notification(item.title, {
        body: item.message,
        tag: item.id,
      });

      notification.onclick = () => {
        window.focus();
        handleNotificationClick(item);
        notification.close();
      };
    });
  }, [browserNotificationPermission, handleNotificationClick, notificationItems]);

  const requestBrowserNotificationPermission = async () => {
    if (!browserNotificationsSupported) {
      toast.warning("Browser notification tidak didukung");
      return;
    }

    const previousPermission = readBrowserNotificationPermission();
    const permission = await window.Notification.requestPermission();
    setBrowserNotificationPermission(permission);

    if (permission === "granted") {
      toast.success("Browser notification aktif", "Notifikasi baru akan muncul saat tab sedang tidak aktif.");
      return;
    }

    if (permission === "denied") {
      toast.warning(
        previousPermission === "denied" ? "Izin browser masih ditolak" : "Izin browser ditolak",
        "Aktifkan lagi dari site settings browser, lalu tekan tombol Cek ulang di panel notifikasi.",
      );
      return;
    }

    toast.info("Izin browser belum diaktifkan");
  };

  const refreshBrowserNotificationPermission = () => {
    setBrowserNotificationPermission(readBrowserNotificationPermission());
  };

  return (
    <header className="relative z-20 flex h-14 min-w-0 shrink-0 items-center justify-between gap-2 border-b border-border bg-surface px-2 sm:gap-4 sm:px-4 lg:mx-1 lg:h-16 lg:rounded-2xl lg:border lg:shadow-card">
      <div className="flex min-w-0 flex-1 items-center gap-1">
        <Button
          aria-label="Buka menu"
          className="h-10 w-10 lg:hidden"
          data-spot="menu"
          onClick={toggleMobileOpen}
          size="icon"
          variant="ghost"
        >
          <Menu className="h-5 w-5" />
        </Button>

        <nav aria-label="Lokasi" className="flex min-w-0 items-center gap-1.5 text-sm">
          <span aria-hidden="true" className="mr-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-module-light text-module lg:h-10 lg:w-10">
            <PageIcon className="h-[18px] w-[18px]" strokeWidth={2} />
          </span>
          <span className="hidden font-semibold uppercase tracking-[0.08em] text-module sm:inline">{breadcrumb.module.label}</span>
          <span aria-hidden="true" className="hidden text-text-tertiary sm:inline">/</span>
          {breadcrumb.to && breadcrumb.to !== pathname ? (
            <Link
              className="truncate rounded-sm font-semibold text-text-primary underline-offset-4 hover:underline focus-visible:shadow-focus focus-visible:outline-none"
              to={breadcrumb.to}
            >
              {breadcrumb.title}
            </Link>
          ) : (
            <span aria-current="page" className="truncate font-semibold text-text-primary">
              {breadcrumb.title}
            </span>
          )}
        </nav>
      </div>

      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        <Button
          aria-label="Cari"
          className="h-10 w-10 lg:hidden"
          data-spot="search"
          onClick={() => setPaletteOpen(true)}
          size="icon"
          variant="ghost"
        >
          <Search className="h-4 w-4" />
        </Button>
        <Button
          aria-label="Panduan halaman ini"
          className="h-10 w-10 gap-1.5 px-0 sm:h-9 sm:w-auto sm:px-2.5"
          data-spot="guide"
          onClick={() => {
            const guide = guideForLocation(pathname, view);
            if (guide) {
              startGuide(guide);
            } else {
              openGuideList();
            }
          }}
          variant="ghost"
        >
          <CircleHelp className="h-4 w-4" />
          <span className="hidden sm:inline">Panduan</span>
        </Button>
        <Button
          aria-label={mode === "dark" ? "Pakai tema terang" : "Pakai tema gelap"}
          className="hidden sm:inline-flex"
          onClick={toggleTheme}
          size="icon"
          variant="ghost"
        >
          {mode === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>

        <div className="relative" ref={notificationsRef}>
          <Button
            aria-label={unreadCount > 0 ? `Notifikasi, ${unreadCount} belum dibaca` : "Notifikasi"}
            className="relative h-10 w-10 sm:h-9 sm:w-9"
            onClick={() => {
              setIsNotificationsOpen((value) => !value);
              setIsProfileOpen(false);
            }}
            size="icon"
            variant="ghost"
          >
            <Bell className="h-4 w-4" />
            {unreadCount > 0 ? (
              <span className="absolute right-0.5 top-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-error px-1 text-[10px] font-semibold leading-none text-error-foreground">
                {unreadLabel}
              </span>
          ) : null}
        </Button>

          {isNotificationsOpen ? (
            <div className={cn(notificationsPanelClasses, "fixed inset-x-2 top-[3.75rem] max-h-[min(32rem,calc(100dvh-5.5rem))] sm:left-auto sm:right-0 sm:top-11 sm:max-h-[420px]")}>
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <h3 className="text-sm font-semibold text-text-primary">Notifikasi</h3>
                <div className="flex items-center gap-2">
                  <button
                    className={buttonVariants({ size: "xs", variant: "outline" })}
                    disabled={markAllMutation.isPending || unreadCount === 0}
                    onClick={() => markAllMutation.mutate()}
                    type="button"
                  >
                    Tandai semua
                  </button>
                  <button
                    aria-label="Tutup notifikasi"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full text-text-secondary transition hover:bg-surface-muted hover:text-text-primary"
                    onClick={() => setIsNotificationsOpen(false)}
                    type="button"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div className="max-h-[calc(100dvh-9.5rem)] overflow-y-auto sm:max-h-[320px]">
                {browserNotificationsSupported && browserNotificationPermission !== "granted" ? (
                  <div className="border-b border-border px-4 py-3">
                    <p className="text-sm text-text-secondary">
                      {browserNotificationPermission === "denied"
                        ? "Notifikasi browser diblokir. Izinkan lewat pengaturan situs di browser, lalu tekan Cek ulang."
                        : "Aktifkan notifikasi browser supaya tetap muncul saat tab ini tidak dibuka."}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Button
                        className="h-8"
                        onClick={() => {
                          void requestBrowserNotificationPermission();
                        }}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        {browserNotificationPermission === "denied" ? "Minta izin lagi" : "Aktifkan browser"}
                      </Button>
                      {browserNotificationPermission === "denied" ? (
                        <Button
                          className="h-8"
                          onClick={refreshBrowserNotificationPermission}
                          size="sm"
                          type="button"
                          variant="ghost"
                        >
                          Cek ulang
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ) : null}
                {notificationItems.length === 0 ? (
                  <div className="px-4 py-8 text-center text-sm text-text-secondary">
                    Belum ada notifikasi.
                  </div>
                ) : (
                  <div className="divide-y divide-border">
                    {notificationItems.map((item) => (
                      <button
                        className={cn(
                          "flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-surface-muted",
                          !item.is_read && "bg-info-light/60",
                        )}
                        key={item.id}
                        onClick={() => handleNotificationClick(item)}
                        type="button"
                      >
                        <span
                          className={cn(
                            "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                            !item.is_read ? "bg-info" : "bg-transparent",
                          )}
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-text-primary">{item.title}</p>
                          <p className="mt-1 text-sm leading-5 text-text-secondary">{item.message}</p>
                          <p className="mt-2 text-xs text-text-tertiary">
                            {formatDateTime(item.created_at)}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </div>

        <div className="relative" ref={profileRef}>
          <button
            aria-expanded={isProfileOpen}
            aria-label="Menu akun"
            data-spot="account"
            className="flex h-11 items-center gap-2.5 rounded-full border border-border bg-surface px-1.5 shadow-xs transition-[border-color,box-shadow] hover:border-border-strong hover:shadow-md focus-visible:shadow-focus focus-visible:outline-none md:pr-3.5"
            onClick={() => {
              setIsProfileOpen((value) => !value);
              setIsNotificationsOpen(false);
            }}
            type="button"
          >
            <ProtectedAvatar
              alt={user?.full_name ?? "Pengguna"}
              avatarUrl={user?.avatar_url}
              className="h-8 w-8"
              fallbackClassName="bg-module text-module-on"
              iconClassName="h-4 w-4"
            />
            <span className="hidden max-w-[160px] text-left leading-tight md:block">
              <span className="block truncate text-sm font-semibold text-text-primary">
                {user?.full_name ?? "Pengguna"}
              </span>
              <span className="block truncate text-xs text-text-secondary">{roleSummary}</span>
            </span>
            <ChevronDown className="hidden h-3.5 w-3.5 text-text-tertiary md:block" />
          </button>

          {isProfileOpen ? (
            <div className={cn(profilePanelClasses, "fixed inset-x-2 top-[3.75rem] max-h-[min(34rem,calc(100dvh-5.5rem))] overflow-y-auto sm:left-auto sm:right-0 sm:top-11 sm:max-h-none")}>
              <div className="border-b border-border px-4 py-4">
                <p className="text-sm font-semibold text-text-primary">{user?.full_name ?? "Pengguna"}</p>
                <p className="mt-0.5 text-sm text-text-secondary">{user?.email ?? "-"}</p>
                <p className="mt-0.5 text-xs text-text-tertiary">{roleSummary}</p>
                {roleLabels.length > 0 ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {roleLabels.map((label) => (
                      <span
                        className="inline-flex rounded-full bg-surface-muted px-2 py-0.5 text-xs font-semibold text-text-secondary"
                        key={label}
                      >
                        {label}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
              <div className="border-b border-border px-4 py-3">
                <div className="flex items-center gap-2 text-xs text-text-secondary mb-2">
                  <Phone className="h-3.5 w-3.5" />
                  <span>Nomor WhatsApp</span>
                </div>
                {isEditingPhone ? (
                  <div className="flex gap-2">
                    <Input
                      className="h-8 text-sm"
                      placeholder="08xxxxxxxxxx"
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          phoneUpdateMutation.mutate(phoneInput.trim() || null);
                        }
                        if (e.key === "Escape") {
                          setIsEditingPhone(false);
                        }
                      }}
                    />
                    <Button
                      className="h-8 px-2 text-xs"
                      disabled={phoneUpdateMutation.isPending}
                      onClick={() => phoneUpdateMutation.mutate(phoneInput.trim() || null)}
                      size="sm"
                    >
                      {phoneUpdateMutation.isPending ? "..." : "Simpan"}
                    </Button>
                  </div>
                ) : (
                  <button
                    className={buttonVariants({ size: "xs", variant: "outline" })}
                    onClick={() => {
                      setPhoneInput(phoneQuery.data?.phone ?? "");
                      setIsEditingPhone(true);
                    }}
                    type="button"
                  >
                    {phoneQuery.data?.phone ? formatPhone(phoneQuery.data.phone) : "Atur nomor"}
                  </button>
                )}
              </div>
              <div className="space-y-3 border-b border-border px-4 py-3">
                <ChoiceRow
                  label="Tema"
                  onChange={setMode}
                  options={[
                    { value: "light", label: "Terang" },
                    { value: "dark", label: "Gelap" },
                  ]}
                  value={mode}
                />
              </div>
              <div className="border-b border-border p-2">
                <Link
                  to="/profile"
                  onClick={() => setIsProfileOpen(false)}
                  className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-text-primary hover:bg-surface-muted transition-colors"
                >
                  <User className="h-4 w-4" />
                  Profil Saya
                </Link>
              </div>
              <div className="p-2">
                <Button
                  className="w-full justify-start text-error hover:bg-error-light hover:text-error"
                  onClick={handleLogout}
                  variant="ghost"
                >
                  <LogOut className="h-4 w-4" />
                  Keluar
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}

/** One setting with two choices, both always visible. */
function ChoiceRow<TValue extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: TValue;
  options: ReadonlyArray<{ value: TValue; label: string }>;
  onChange: (value: TValue) => void;
}) {
  return (
    <div aria-label={label} className="flex items-center justify-between gap-3" role="group">
      <span className="text-sm font-medium text-text-primary">{label}</span>
      <div className="inline-flex gap-1 rounded-lg bg-surface-muted p-1">
        {options.map((option) => (
          <button
            aria-pressed={option.value === value}
            className={cn(
              "h-8 rounded-md px-3 text-sm font-semibold transition-colors duration-150 focus-visible:shadow-focus focus-visible:outline-none",
              option.value === value ? "bg-module text-module-on shadow-button" : "text-text-secondary hover:text-text-primary",
            )}
            key={option.value}
            onClick={() => onChange(option.value)}
            type="button"
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function formatPhone(phone: string) {
  return phone.startsWith("+") ? phone : `+${phone}`;
}

function resolveNotificationHref(item: NotificationItem) {
  if (item.type === "tracker_reminder") {
    return "/operational/tracker";
  }

  if (item.reference_type === "lead_follow_up") {
    return "/marketing/leads?follow_up=true";
  }

  if (!item.reference_id || !item.reference_type) {
    return null;
  }

  switch (item.reference_type) {
    case "reimbursement":
      return `/hris/reimbursements/${item.reference_id}`;
    case "debt":
      return `/hris/kasbon/${item.reference_id}`;
    case "project":
      return item.type === "project.revision.out_of_contract"
        ? `/operational/projects/${item.reference_id}?view=contract`
        : `/operational/projects/${item.reference_id}`;
    case "client_invoice":
      return `/operational/invoices/${item.reference_id}`;
    case "campaign":
      return `/marketing/campaigns#campaign:${encodeURIComponent(item.reference_id)}`;
    case "lead":
      return `/marketing/leads#lead:${encodeURIComponent(item.reference_id)}`;
    default:
      return null;
  }
}

