import { useEffect, useRef } from "react";

import { runFacadeLights } from "@/components/auth/facade-lights";
import { cn } from "@/lib/utils";

interface FacadeProps {
  className?: string;
  /** Keeps the K lit. Without it the building only has its passing lights. */
  showLetter?: boolean;
}

/** The KANTOR building at night: its lights come on, leave a K, and people
 *  keep working behind the other windows. */
export function Facade({ className, showLetter = true }: FacadeProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    return runFacadeLights(canvasRef.current, showLetter);
  }, [showLetter]);

  return <canvas aria-hidden="true" className={cn("block h-full w-full", className)} ref={canvasRef} />;
}
