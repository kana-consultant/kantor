import { useEffect, useState } from "react";
import { UserRound } from "lucide-react";

import { cn } from "@/lib/utils";
import { fetchProtectedFileBlob, parseProtectedFilePath } from "@/services/files";

const avatarObjectUrlCache = new Map<string, string>();

interface ProtectedAvatarProps {
  name?: string | null;
  avatarUrl?: string | null;
  srcOverride?: string | null;
  className?: string;
  fallbackClassName?: string;
  iconClassName?: string;
  alt?: string;
}

export function ProtectedAvatar({
  name,
  avatarUrl,
  srcOverride,
  className,
  fallbackClassName,
  iconClassName,
  alt,
}: ProtectedAvatarProps) {
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(srcOverride ?? null);

  useEffect(() => {
    let active = true;

    if (srcOverride) {
      setResolvedSrc(srcOverride);
      return () => {
        active = false;
      };
    }

    const rawValue = avatarUrl?.trim() ?? "";
    if (!rawValue) {
      setResolvedSrc(null);
      return () => {
        active = false;
      };
    }

    if (
      rawValue.startsWith("http://") ||
      rawValue.startsWith("https://") ||
      rawValue.startsWith("blob:") ||
      rawValue.startsWith("data:") ||
      rawValue.startsWith("/")
    ) {
      setResolvedSrc(rawValue);
      return () => {
        active = false;
      };
    }

    const cached = avatarObjectUrlCache.get(rawValue);
    if (cached) {
      setResolvedSrc(cached);
      return () => {
        active = false;
      };
    }

    const reference = parseProtectedFilePath(rawValue);
    if (!reference) {
      setResolvedSrc(rawValue);
      return () => {
        active = false;
      };
    }

    setResolvedSrc(null);
    void fetchProtectedFileBlob(reference.type, reference.resourceId, reference.filename)
      .then((blob) => {
        if (!active) {
          return;
        }

        const objectUrl = URL.createObjectURL(blob);
        avatarObjectUrlCache.set(rawValue, objectUrl);
        setResolvedSrc(objectUrl);
      })
      .catch(() => {
        if (active) {
          setResolvedSrc(null);
        }
      });

    return () => {
      active = false;
    };
  }, [avatarUrl, srcOverride]);

  if (resolvedSrc) {
    return (
      <img
        alt={alt ?? name ?? "Avatar"}
        className={cn("rounded-full object-cover", className)}
        src={resolvedSrc}
      />
    );
  }

  const initials = initialsOf(name ?? alt);

  return (
    <div
      aria-hidden="true"
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-module-light text-module-dark",
        className,
        fallbackClassName,
      )}
    >
      {initials ? (
        <svg className="h-full w-full" viewBox="0 0 40 40">
          <text dominantBaseline="central" fill="currentColor" fontSize="15" fontWeight="600" textAnchor="middle" x="20" y="20.5">
            {initials}
          </text>
        </svg>
      ) : (
        <UserRound className={cn("h-1/2 w-1/2", iconClassName)} />
      )}
    </div>
  );
}

/** "Eka Putri Lestari" is EL: first and last name. */
function initialsOf(name?: string | null) {
  const words = (name ?? "").trim().split(/\s+/).filter((word) => /^\p{L}/u.test(word));
  const last = words.length > 1 ? words[words.length - 1] : undefined;
  return `${words[0]?.charAt(0) ?? ""}${last?.charAt(0) ?? ""}`.toUpperCase();
}
