import { redirect } from "next/navigation";

/** Old link: Crews is now Communities. */
export default async function CrewRedirect({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  redirect(`/communities/${encodeURIComponent(slug)}`);
}
