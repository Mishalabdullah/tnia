const footerCols = [
  {
    heading: "Product",
    links: ["Features", "Pricing", "For Teams", "Changelog"],
  },
  {
    heading: "Company",
    links: ["About", "Blog", "Careers", "Contact"],
  },
  {
    heading: "Legal",
    links: ["Privacy", "Terms", "Security"],
  },
];

export default function Footer() {
  return (
    <footer className="bg-[#0F172A] text-white/35 pt-14 pb-7 px-7">
      <div className="max-w-[1100px] mx-auto">
        {/* Top grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr] gap-10 pb-10 border-b border-white/7 mb-6">
          {/* Brand */}
          <div>
            <a href="#" className="inline-flex items-center gap-[9px] no-underline text-white font-['Sora'] font-semibold text-[18px] tracking-[-0.02em] mb-2.5">
              <div className="w-7 h-7 rounded-[8px] bg-[#1D4ED8] grid place-items-center">
                <svg width="14" height="14" viewBox="0 0 128 128" fill="none">
                  <rect x="20" y="30" width="88" height="18" rx="9" fill="white" />
                  <rect x="52" y="30" width="18" height="72" rx="9" fill="white" />
                </svg>
              </div>
              Tnia
            </a>
            <p className="text-[13px] leading-[1.7] max-w-[220px]">
              Your AI interview coach. Practice smarter, get hired faster.
            </p>
          </div>

          {/* Columns */}
          {footerCols.map((col) => (
            <div key={col.heading}>
              <h5 className="text-[13px] font-semibold text-white/65 mb-[14px]">{col.heading}</h5>
              {col.links.map((link) => (
                <a
                  key={link}
                  href="#"
                  className="block text-white/35 no-underline text-[13px] mb-2 transition-colors duration-150 hover:text-white/75"
                >
                  {link}
                </a>
              ))}
            </div>
          ))}
        </div>

        {/* Bottom bar */}
        <div className="flex items-center justify-between text-[12px]">
          <span>&copy; 2025 Tnia, Inc.</span>
          <div className="flex gap-1.5">
            {/* Twitter/X */}
            <a
              href="#"
              aria-label="Twitter"
              className="w-[30px] h-[30px] rounded-[8px] border border-white/8 text-white/35 grid place-items-center no-underline transition-all duration-150 hover:bg-white/6 hover:text-white/70"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
                <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
              </svg>
            </a>
            {/* LinkedIn */}
            <a
              href="#"
              aria-label="LinkedIn"
              className="w-[30px] h-[30px] rounded-[8px] border border-white/8 text-white/35 grid place-items-center no-underline transition-all duration-150 hover:bg-white/6 hover:text-white/70"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
                <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
              </svg>
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
