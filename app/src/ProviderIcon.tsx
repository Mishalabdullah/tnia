import type { Provider } from "./workspace";

const codexPetals = [0, 60, 120, 180, 240, 300];

export default function ProviderIcon(props: { provider: Provider }) {
  switch (props.provider) {
    case "codex":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round">
          {codexPetals.map((angle) => (
            <path d="M12 3.2l3.2 1.85v3.7L12 10.6 8.8 8.75v-3.7z" transform={`rotate(${angle} 12 12)`} />
          ))}
          <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
        </svg>
      );
    case "claude":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round">
          <g stroke-width="1.9">
            <path d="M14.4 12h6.8M13.2 14.08l3.4 5.89M10.8 14.08l-3.4 5.89M9.6 12H2.8M10.8 9.92l-3.4-5.89M13.2 9.92l3.4-5.89" />
          </g>
          <g stroke-width="1.5" opacity="0.8">
            <path d="M13.91 13.1l4.67 2.7M12 14.2v5.4M10.09 13.1l-4.67 2.7M10.09 10.9l-4.67-2.7M12 9.8V4.4M13.91 10.9l4.67-2.7" />
          </g>
        </svg>
      );
    case "antigravity":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none">
          <defs>
            <linearGradient id="tnia-provider-antigravity" x1="4" y1="20" x2="20" y2="4" gradientUnits="userSpaceOnUse">
              <stop stop-color="#4285f4" />
              <stop offset="0.5" stop-color="#9b72cb" />
              <stop offset="1" stop-color="#ea4335" />
            </linearGradient>
          </defs>
          <path d="M12 3.4 19.4 19.6h-4.1L12 12.2 8.7 19.6H4.6z" fill="url(#tnia-provider-antigravity)" />
          <ellipse cx="12" cy="12" rx="10.2" ry="4.4" transform="rotate(-28 12 12)" stroke="#fbbc04" stroke-width="1.5" />
          <circle cx="20.2" cy="7.6" r="1.6" fill="#34a853" />
        </svg>
      );
    case "opencode":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3.2" y="3.8" width="17.6" height="16.4" rx="4.4" />
          <path d="M7.2 9.6 10.2 12l-3 2.4M12.4 14.6h4.4" />
        </svg>
      );
  }
}
