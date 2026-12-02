import React, { Suspense } from "react";
import type { Metadata } from "next";
import "./globals.css";
import { PwaProvider } from "@/components/pwa/PwaRegister";

export const metadata: Metadata = {
  title: "UPAHAR Delivery Rider App",
  description: "Live order dispatch, customer delivery navigation, and OTP verification for Upahar delivery riders.",
  manifest: "/manifest-rider.json",
  icons: {
    icon: "/icons/rider-192.png",
    apple: "/icons/apple-touch-rider.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-upahar-theme="original-maroon" suppressHydrationWarning>
      <body className="antialiased bg-stone-900 text-stone-100 min-h-screen w-full max-w-full overflow-x-clip">
        <Suspense fallback={null}>
          <PwaProvider>{children}</PwaProvider>
        </Suspense>
      </body>
    </html>
  );
}
