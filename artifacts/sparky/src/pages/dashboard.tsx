import { UserButton, useUser } from "@clerk/react";
import WorkspaceHome from "@/components/workspace-home";

// Signed-in dashboard. The shared shell keeps the guest and account views
// consistent while Clerk supplies the identity chip.
export default function WorkspaceDashboard() {
  const { user } = useUser();
  const displayName = user?.firstName || user?.username || undefined;
  return <WorkspaceHome mode="account" displayName={displayName} userSlot={<UserButton />} />;
}
