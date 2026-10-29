import "./globals.css";

export const metadata = {
  title: { default: "Wikihub", template: "%s | Wikihub" },
  description: "Self-hosted ADO wiki replica",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
