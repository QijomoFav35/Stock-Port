/** The copy sign turns into a check. */
import Icon from "@/components/Icon";

export default function CopyIcon({ done, size = 18 }: { done: boolean; size?: number }) {
  return (
    <span className={`morph${done ? " done" : ""}`} aria-hidden="true">
      <Icon name="ph-copy" size={size} />
      <Icon name="ph-check" size={size} />
    </span>
  );
}
