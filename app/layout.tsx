import type { Metadata } from "next";
import "./globals.css";
import TopNav from "@/components/TopNav";

export const metadata: Metadata = {
  title: "RNLI Night Cover Rota",
  description: "Mobile-friendly crew and rota dashboard for night cover.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-100 antialiased">
        <TopNav />
        {children}
      </body>
    </html>
  );
}
