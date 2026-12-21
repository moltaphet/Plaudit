import type { Status } from "../lib/genlayer";
import { STAMP } from "../lib/format";

/** The verdict as a rubber stamp. Slight tilt per submission so a wall of them looks hand-made. */
export default function Stamp({ status, id, size = "md" }: { status: Status; id: number; size?: "md" | "lg" }) {
  const s = STAMP[status];
  const tilt = ((id * 37) % 9) - 6;
  return (
    <span className={`stamp stamp-${s.tone} stamp-${size}`} style={{ transform: `rotate(${tilt}deg)` }}>
      {s.word}
    </span>
  );
}
