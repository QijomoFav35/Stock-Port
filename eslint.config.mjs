import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      "out/**",
      "build/**",
      "next-env.d.ts",
    ],
  },
  {
    // One Connect button on the whole site, in the top bar. Everything else uses the text link in components/ConnectPrompt.tsx.
    files: ["app/**/*.tsx", "components/**/*.tsx"],
    ignores: ["components/ConnectIsland.tsx", "app/deploy-*/**"],
    rules: {
      "no-restricted-imports": ["error", { paths: [
        { name: "@/components/ConnectButton", message: "Only the top bar has a Connect button. Use ConnectPrompt." },
        { name: "@/components/ConnectPrompt", importNames: ["openConnect"], message: "Use the ConnectPrompt link, not a button of your own." },
      ] }],
    },
  },
];

export default eslintConfig;
