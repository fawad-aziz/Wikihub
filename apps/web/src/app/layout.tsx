import { cookies } from "next/headers";
// Import the UI kit once at the root: tokens first, then components, then the
// small amount of app-only glue (design rule 1 - do not duplicate the kit).
import "../../../../design/tokens.css";
import "../../../../design/wikihub.css";
import "./globals.css";
import { IconSprite } from "../components/Icon";

export const metadata = {
  title: { default: "Wikihub", template: "%s | Wikihub" },
  description: "Self-hosted ADO wiki replica",
};

/** Theme from the wikihub-theme cookie; absent -> follow the OS preference. */
function themeFromCookie(): "light" | "dark" | undefined {
  const value = cookies().get("wikihub-theme")?.value;
  return value === "light" || value === "dark" ? value : undefined;
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const theme = themeFromCookie();
  return (
    <html lang="en" data-theme={theme}>
      <body>
        <IconSprite />
        {children}
      </body>
    </html>
  );
}
