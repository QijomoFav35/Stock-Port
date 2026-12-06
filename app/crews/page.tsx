import { redirect } from "next/navigation";

/** Old link: Crews is now Communities. */
export default function CrewsRedirect() {
  redirect("/communities");
}
