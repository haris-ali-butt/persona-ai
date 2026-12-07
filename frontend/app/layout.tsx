import type { Metadata } from "next";
import "./globals.css";
import "./profile.css";

export const metadata: Metadata = {
  title: "PersonaAI — Your personal space",
  description: "A thoughtful assistant that adapts to you.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
