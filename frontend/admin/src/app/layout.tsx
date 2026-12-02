import React, { Suspense } from "react";
import type { Metadata } from "next";
import "./globals.css";
import { PwaProvider } from "@/components/pwa/PwaRegister";

export const metadata: Metadata = {
  title: "UPAHAR Admin & Kitchen Operations",
  description: "Administration dashboard, live order queue, rider allocation, and kitchen display.",
  manifest: "/manifest-admin.json",
  icons: {
    icon: "/icons/admin-192.png",
    apple: "/icons/apple-touch-admin.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-upahar-theme="original-maroon" suppressHydrationWarning>
      <body className="antialiased bg-stone-100 text-[#141210] min-h-screen w-full max-w-full overflow-x-clip">
        <Suspense fallback={null}>
          <PwaProvider>{children}</PwaProvider>
        </Suspense>
      </body>
    </html>
  );
}
