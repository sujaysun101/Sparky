import WorkspaceHome from "@/components/workspace-home";

// The guest workspace is the destination for "Try a project as a guest" in the
// local preview. It shares the SaaS dashboard shell with the signed-in view.
export default function GuestWorkspacePage() {
  return <WorkspaceHome mode="guest" />;
}
