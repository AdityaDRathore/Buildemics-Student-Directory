import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Buildemics — Student Public Directory",
  description: "Placeholder layout for M1 foundation typecheck; replaced in M5.",
};

// Temporary M1 placeholder layout — replaced by M5 frontend implementation.
export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
