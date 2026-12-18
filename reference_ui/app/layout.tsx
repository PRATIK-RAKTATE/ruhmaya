import type { Metadata } from "next";
import "./styles.css";

export const metadata: Metadata = {
  title: "Frequency Lab | Newtown | Sydney | Sound Healing | Home - The Frequency Lab",
  description: "Australia’s first immersive sound medicine studio, in Newtown, Sydney.",
  icons: { icon: "/media/favicon.png" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en-AU"><body id="top">{children}</body></html>;
}
