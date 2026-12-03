import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // eslint-config-next 16.5.0 (security bump) pulled in eslint-plugin-react-hooks
  // 7.1.1, which turned these React Compiler checks into errors across code
  // that predates them. Warn while the existing call sites are fixed; set back
  // to "error" once the last ones (DealsClient.tsx) are done.
  {
    rules: {
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/preserve-manual-memoization": "warn",
      "react-hooks/purity": "warn",
      "react-hooks/refs": "warn",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Generated / scratch / tooling dirs — linting these produced noise that
    // drowned out real findings (nested worktrees under .claude, build temp).
    "**/.next/**",
    ".tmp/**",
    ".claude/**",
  ]),
]);

export default eslintConfig;
