import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Tnia — Interview with confidence.",
  description: "Paste any job description. Practice with a realistic AI interviewer. Get scored feedback that sharpens every answer.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
