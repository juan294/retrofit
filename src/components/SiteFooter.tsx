import { CONTACT_URL, SOURCE_URL } from "@/lib/site/own-site";

/** The shared footer with site links and the copyright notice. */
export function SiteFooter() {
  return (
    <footer className="fi-footer">
      <nav aria-label="Footer">
        <a href="/pricing">Pricing</a>
        <a href="/privacy">Privacy</a>
        <a href="/terms">Terms</a>
        <a href={SOURCE_URL}>Source code</a>
        <a href={CONTACT_URL}>Contact</a>
      </nav>
      <small className="fi-footer-copyright">© 2026. All rights reserved.</small>
    </footer>
  );
}
