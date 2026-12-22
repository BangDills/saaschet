import { notFound } from "next/navigation";
import DemoClient from "./demo-client";

export const dynamic = "force-dynamic";

/**
 * A provider-free product tour for reviewers and local development.
 * Development keeps the route available by default. Production deployments
 * must opt in explicitly so a demo cannot be mistaken for a real workspace.
 */
export default function DemoPage() {
  const enabled = process.env.NODE_ENV !== "production" || process.env.DEMO_MODE === "true";
  if (!enabled) notFound();
  return <DemoClient />;
}
