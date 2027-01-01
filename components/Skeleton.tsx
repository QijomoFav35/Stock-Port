"use client";
/** Gray shapes in the size of what is coming, so nothing jumps when it arrives. They stand still. */
import { useTr } from "@/components/LangProvider";

export const Bone = ({ w, h = 14 }: { w: number | string; h?: number }) => <span className="skel bone" style={{ width: w, height: h }} />;

/** A name with a line under it, and a button when the real row has one. */
export function BoneRows({ n, button }: { n: number; button?: boolean }) {
  return Array.from({ length: n }, (_, i) => (
    <div key={i} className="bone-row">
      <span className="bone-name">
        <Bone w={96} h={16} />
        <Bone w={140} h={12} />
      </span>
      {button && <Bone w={76} h={36} />}
    </div>
  ));
}

export function BoneBox({ label, children }: { label: string; children: React.ReactNode }) {
  const tr = useTr();
  return (
    <div role="status" aria-label={tr(label)}>
      <div aria-hidden="true" style={{ display: "grid", gap: 16, marginBottom: 16 }}>
        {children}
      </div>
    </div>
  );
}
