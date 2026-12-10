import type { Metadata, Viewport } from "next";
import "./globals.css";

const defaultUrl = process.env.VERCEL_URL
  ? `https://${process.env.VERCEL_URL}`
  : "https://lovely-weather-london.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(defaultUrl),
  title: "Lovely Weather We're Having",
  description:
    "The room decides London's weather in real time — an interactive sodium-light homage to Olafur Eliasson's The Weather Project.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#060300",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body className="bg-[#060300] text-[#ffd88a] antialiased overflow-hidden">
        {children}
      </body>
    </html>
  );
}
