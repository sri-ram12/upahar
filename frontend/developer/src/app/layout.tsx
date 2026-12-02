import React, { Suspense } from "react";
import type { Metadata } from "next";
import "./globals.css";
import { PwaProvider } from "@/components/pwa/PwaRegister";

export const metadata: Metadata = {
  title: "UPAHAR Developer Master Hub",
  description: "Multi-panel switcher, real-time Socket.IO event inspector, and automated order simulator.",
  manifest: "/manifest-dev.json",
  icons: {
    icon: "/icons/dev-192.png",
    apple: "/icons/apple-touch-dev.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-upahar-theme="original-maroon" suppressHydrationWarning>
      <body className="antialiased bg-[#121110] text-stone-100 min-h-screen w-full max-w-full overflow-x-clip">
        <Suspense fallback={null}>
          <PwaProvider>{children}</PwaProvider>
        </Suspense>
      </body>
    </html>
  );
}
