import { ImageResponse } from "next/og";

export const size = {
  width: 32,
  height: 32,
};
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#070300",
          borderRadius: "7px",
          position: "relative",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            width: "26px",
            height: "26px",
            borderRadius: "50%",
            background:
              "radial-gradient(circle, #fff4cc 0%, #ffc24d 58%, rgba(255,146,16,0.22) 85%, rgba(0,0,0,0) 100%)",
            display: "flex",
          }}
        />
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            height: "9px",
            background: "#060300",
            display: "flex",
          }}
        />
      </div>
    ),
    { ...size },
  );
}
