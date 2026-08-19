import { ImageResponse } from "next/og";

/**
 * The card that appears when a link to Instilify is shared.
 *
 * Generated at build time rather than committed as a binary: the wording is
 * then reviewable in a diff, which matters on a surface whose whole job is
 * making a claim about the product to someone who has never seen it.
 *
 * It carries the seal, the name and one sentence. No metrics, no logos and no
 * testimonials — there are none to show, and this is the first thing a stranger
 * sees.
 */
// Deliberately not the edge runtime: this image never changes, so it is
// prerendered at build time. A dynamic route would need a running server, and
// would fail outright on a static deploy.
export const alt = "Instilify — creator campaigns with payments held in escrow";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const INK = "#0c0c1d";
const PAPER = "#f5f2ea";
const SEAL = "#E0402F";

export default function OpengraphImage() {
  // The same seal as the site mark: a notched disc with an "i" cut out of it.
  const notches = Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * Math.PI * 2;
    return { x: 20 + Math.cos(a) * 18.6, y: 20 + Math.sin(a) * 18.6 };
  });

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          background: INK,
          padding: "0 96px",
          // A single warm bloom behind the mark, so the card is not a flat
          // rectangle without resorting to a gradient across the whole face.
          backgroundImage: `radial-gradient(900px 500px at 12% 18%, rgba(224,64,47,0.16), transparent 60%)`,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
          <svg width="64" height="64" viewBox="0 0 40 40">
            {notches.map((n, i) => (
              <circle key={i} cx={n.x} cy={n.y} r="2.6" fill={SEAL} />
            ))}
            <circle cx="20" cy="20" r="17.4" fill={SEAL} />
            <circle cx="20" cy="20" r="13.6" fill="none" stroke={INK} strokeWidth="1.4" opacity="0.5" />
            <circle cx="20" cy="13.4" r="2.5" fill={INK} />
            <path d="M17.6 18.4h4.8v9.6a2.4 2.4 0 0 1-4.8 0z" fill={INK} />
          </svg>
          <div style={{ fontSize: 46, fontWeight: 800, color: PAPER, letterSpacing: -1.2 }}>
            Instilify
          </div>
        </div>

        <div
          style={{
            marginTop: 44,
            fontSize: 66,
            fontWeight: 800,
            color: PAPER,
            letterSpacing: -2.4,
            lineHeight: 1.08,
            maxWidth: 940,
          }}
        >
          Creator campaigns, with the money held until the work is approved.
        </div>

        <div style={{ marginTop: 30, fontSize: 27, color: "rgba(245,242,234,0.5)", maxWidth: 860 }}>
          Escrow-protected payments · milestones and approvals · reputation from settled deals
        </div>
      </div>
    ),
    size,
  );
}
