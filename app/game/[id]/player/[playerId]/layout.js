import { notFound } from "next/navigation";

// Outside the page's loading boundary, so a malformed player id gets a real
// 404 status before anything streams (inside it, notFound() can only send a
// noindex 404 page with status 200; see the loading.js docs on status codes).
// Synchronous apart from params: it must not delay the loading skeleton.
export default async function PlayerLayout({ children, params }) {
  const { playerId } = await params;
  if (!/^\d{1,12}$/.test(playerId || "")) notFound();
  return children;
}
