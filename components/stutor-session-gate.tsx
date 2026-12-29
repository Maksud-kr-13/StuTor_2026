import { router, usePathname } from "expo-router";
import { useEffect } from "react";

import { useStuTor } from "@/lib/stutor-state";
import { getPendingVerificationHandoff, isPendingVerificationHandoffActive } from "@/lib/firebase-client";
import { StuTorLoadingScreen } from "@/components/stutor-loading-screen";
import { canRenderSessionRoute, isPublicSessionRoute } from "@/lib/auth-route-policy";

/** Ensures a signed-out profile cannot remain on a protected tab or chat route. */
export function StuTorSessionGate({ children }: { children: React.ReactNode }) {
  const { hydrated, isSignedIn, firebaseUid, profile, profileRestoreIssue, retryProfileRestore } = useStuTor();
  const pathname = usePathname();

  useEffect(() => {
    if (!hydrated || isSignedIn) return;
    // Keep the pending screen stable and restore a completed handoff before
    // sending an unverified account back to login after an app restart.
    if (pathname === "/auth/verification-pending") return;
    let active = true;
    void (async () => {
      const pending = firebaseUid ? await getPendingVerificationHandoff(firebaseUid) : null;
      if (!active) return;
      if (pending || isPendingVerificationHandoffActive()) {
        router.replace({ pathname: "/auth/verification-pending", params: { email: pending?.email || "", rateLimited: "0", emailSent: "1" } });
      } else if (!isPublicSessionRoute(pathname)) {
        router.replace("/welcome");
      }
    })();
    return () => { active = false; };
  }, [hydrated, isSignedIn, pathname, firebaseUid]);

  return hydrated && canRenderSessionRoute(pathname, hydrated, isSignedIn)
    ? <>{children}</>
    : <StuTorLoadingScreen profileRestoreIssue={Boolean(firebaseUid && !profile && !hydrated && profileRestoreIssue)} onRetry={retryProfileRestore} />;
}
