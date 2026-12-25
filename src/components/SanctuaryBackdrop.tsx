/**
 * Atmósfera viva de fondo (GPU-only CSS + SVG inline < 2 kB, pointer-events: none):
 * - Dos orbes radiales que respiran lentamente (~16 s, respeta prefers-reduced-motion)
 * - Grano sutil de papel fino (feTurbulence inline)
 * - Silueta orgánica de horizonte suave al pie de la pantalla
 */
export function SanctuaryBackdrop() {
  return (
    <div className="sanctuary-backdrop" aria-hidden="true">
      <div className="ambient-orb ambient-orb-primary" />
      <div className="ambient-orb ambient-orb-secondary" />

      {/* Grano fino de papel casi imperceptible */}
      <svg className="paper-grain-svg" width="100%" height="100%">
        <filter id="edp-paper-grain">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.78"
            numOctaves="2"
            stitchTiles="stitch"
          />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect width="100%" height="100%" filter="url(#edp-paper-grain)" />
      </svg>

      {/* Silueta orgánica minimalista de horizonte / colinas */}
      <svg
        className="horizon-silhouette"
        viewBox="0 0 1440 260"
        preserveAspectRatio="none"
        focusable="false"
      >
        <path
          className="horizon-layer-back"
          d="M0,156 C240,108 420,188 740,138 C1020,94 1230,148 1440,118 L1440,260 L0,260 Z"
        />
        <path
          className="horizon-layer-front"
          d="M0,196 C290,158 510,224 840,180 C1120,142 1280,192 1440,168 L1440,260 L0,260 Z"
        />
      </svg>
    </div>
  );
}
