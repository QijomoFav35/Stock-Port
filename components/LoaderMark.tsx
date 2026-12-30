import { getTr } from "@/lib/i18nServer";
import FinMark from "@/components/FinMark";

/** Loading mark: the fin, no box behind it. */
export default async function LoaderMark({ size = 56 }: { size?: number }) {
  const tr = await getTr();
  return <FinMark id="ldr" size={size} label={tr("Loading")} />;
}
