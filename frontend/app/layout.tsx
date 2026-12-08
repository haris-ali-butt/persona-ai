import type { Metadata } from "next";
import "./globals.css";
import "./profile.css";

const deploymentHost = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;

export const metadata: Metadata = {
  metadataBase: new URL(deploymentHost ? `https://${deploymentHost}` : "http://localhost:3000"),
  title: "PersonaAI | Your personal space",
  description: "A thoughtful personal assistant that remembers what matters to you.",
  applicationName: "PersonaAI",
  icons: {
    icon: [{ url: "/icon.png", type: "image/png" }],
    apple: [{ url: "/icon.png", type: "image/png" }],
  },
  openGraph: {
    title: "PersonaAI | Your personal space",
    description: "A thoughtful personal assistant that remembers what matters to you.",
    type: "website",
    images: [{ url: "/persona-ai-rabbit-badge.png", width: 512, height: 512, alt: "PersonaAI hare brain emblem" }],
  },
  twitter: {
    card: "summary",
    title: "PersonaAI | Your personal space",
    description: "A thoughtful personal assistant that remembers what matters to you.",
    images: ["/persona-ai-rabbit-badge.png"],
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
