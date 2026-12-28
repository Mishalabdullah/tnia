// Wing's CSP blocks data URLs, including Vite's automatically inlined small SVGs.
import antigravity from "@lobehub/icons-static-svg/icons/antigravity-color.svg?no-inline";
import claude from "@lobehub/icons-static-svg/icons/claudecode-color.svg?no-inline";
import codex from "@lobehub/icons-static-svg/icons/codex-color.svg?no-inline";
import opencode from "@lobehub/icons-static-svg/icons/opencode.svg?no-inline";
import type { Provider } from "./workspace";

const logos: Record<Provider, string> = { antigravity, claude, codex, opencode };

export default function ProviderIcon(props: { provider: Provider }) {
  return <img src={logos[props.provider]} width="24" height="24" alt="" />;
}
