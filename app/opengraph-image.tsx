import { ImageResponse } from "next/og";

export const alt =
  "Lovely Weather We're Having — Interactive London weather homage to Olafur Eliasson";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          position: "relative",
          overflow: "hidden",
          background:
            "linear-gradient(180deg, #0b0500 0%, #3a1d02 36%, #995206 62%, #1d0d01 63%, #060300 100%)",
          padding: "56px 68px",
          color: "#ffedc2",
          fontFamily: "Georgia, serif",
        }}
      >
        {/* Eliasson Sodium Sun Corona */}
        <div
          style={{
            position: "absolute",
            left: "50%",
            top: "290px",
            width: "560px",
            height: "560px",
            marginLeft: "-280px",
            marginTop: "-280px",
            borderRadius: "50%",
            background:
              "radial-gradient(circle, rgba(255,235,175,0.95) 0%, rgba(255,180,55,0.68) 32%, rgba(255,130,15,0.22) 64%, rgba(0,0,0,0) 76%)",
            display: "flex",
          }}
        />

        {/* Crisp Sun Disc */}
        <div
          style={{
            position: "absolute",
            left: "50%",
            top: "290px",
            width: "210px",
            height: "210px",
            marginLeft: "-105px",
            marginTop: "-105px",
            borderRadius: "50%",
            background:
              "radial-gradient(circle, #fff8dc 0%, #ffd275 72%, rgba(255,176,42,0.25) 100%)",
            display: "flex",
          }}
        />

        {/* London Skyline Pure Black Silhouette SVG */}
        <svg
          width="1200"
          height="320"
          viewBox="0 0 1200 320"
          style={{
            position: "absolute",
            left: 0,
            top: "120px",
          }}
        >
          {/* Distant Bankside base */}
          <rect x="0" y="254" width="1200" height="32" fill="#060300" />
          {/* Parliament & Big Ben */}
          <rect x="70" y="218" width="90" height="48" fill="#060300" />
          <rect x="58" y="172" width="24" height="94" fill="#060300" />
          <rect x="164" y="128" width="22" height="138" fill="#060300" />
          <rect x="160" y="108" width="30" height="22" fill="#060300" />
          <polygon points="162,108 175,56 188,108" fill="#060300" />
          <circle cx="175" cy="119" r="5.5" fill="#ffe086" />
          {/* London Eye */}
          <circle
            cx="366"
            cy="188"
            r="64"
            fill="none"
            stroke="#060300"
            strokeWidth="4"
          />
          <line
            x1="366"
            y1="188"
            x2="332"
            y2="266"
            stroke="#060300"
            strokeWidth="4.5"
          />
          <line
            x1="366"
            y1="188"
            x2="384"
            y2="266"
            stroke="#060300"
            strokeWidth="4.5"
          />
          {/* Tate Modern Chimney */}
          <rect x="496" y="226" width="84" height="40" fill="#060300" />
          <rect x="531" y="170" width="14" height="96" fill="#060300" />
          {/* St Paul's Cathedral */}
          <rect x="616" y="218" width="148" height="48" fill="#060300" />
          <rect x="660" y="190" width="60" height="30" fill="#060300" />
          <circle cx="690" cy="190" r="31" fill="#060300" />
          <rect x="683" y="144" width="14" height="20" fill="#060300" />
          <rect x="688.5" y="128" width="3" height="18" fill="#060300" />
          {/* The Gherkin */}
          <path
            d="M871,266 C860,198 865,124 888,104 C911,124 916,198 905,266 Z"
            fill="#060300"
          />
          {/* The Shard */}
          <polygon
            points="992,266 1018,62 1024,28 1031,56 1037,42 1058,266"
            fill="#060300"
          />
          <circle cx="1024" cy="25" r="3" fill="#ffc450" />
        </svg>

        {/* Thames Sun Shimmer */}
        <div
          style={{
            position: "absolute",
            left: "50%",
            top: "406px",
            width: "340px",
            height: "150px",
            marginLeft: "-170px",
            background:
              "radial-gradient(ellipse at top, rgba(255,204,96,0.52) 0%, rgba(255,152,24,0.18) 48%, rgba(0,0,0,0) 78%)",
            display: "flex",
          }}
        />

        {/* Top Editorial Typography */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            position: "relative",
          }}
        >
          <div
            style={{
              fontSize: "16px",
              letterSpacing: "0.26em",
              textTransform: "uppercase",
              color: "rgba(255, 196, 86, 0.85)",
              fontFamily: "monospace",
            }}
          >
            SUPABASE BUILDER DAY LONDON · INTERACTIVE INSTALLATION
          </div>
          <div
            style={{
              marginTop: "14px",
              fontSize: "74px",
              fontStyle: "italic",
              lineHeight: 1.04,
              color: "#ffedc2",
              textShadow: "0 4px 28px rgba(0,0,0,0.85)",
            }}
          >
            Lovely Weather We&apos;re Having
          </div>
        </div>

        {/* Bottom Caption */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-end",
            position: "relative",
            borderTop: "1px solid rgba(255, 184, 72, 0.28)",
            paddingTop: "18px",
            fontSize: "18px",
            fontFamily: "monospace",
            color: "rgba(255, 224, 158, 0.86)",
          }}
        >
          <span>The room decides London&apos;s weather · Rain · Fog · Sun</span>
          <span style={{ color: "#ffb840" }}>
            Anonymous Auth · Realtime · Edge Functions
          </span>
        </div>
      </div>
    ),
    {
      ...size,
    },
  );
}
