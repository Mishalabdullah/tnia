import type { Metadata } from "next";
import "./globals.css";
import { ModalProvider } from "@/components/ModalContext";
import TallyModal from "@/components/TallyModal";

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
      <body className="antialiased">
        <ModalProvider>
          {children}
          <TallyModal />
        </ModalProvider>
      </body>
    </html>
  );
}
