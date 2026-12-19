import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig, globalIgnores } from "eslint/config";

const SQL_DDL_RE =
  /\b(?:ALTER\s+TABLE|CREATE\s+(?:UNIQUE\s+)?(?:TABLE|INDEX)|DROP\s+(?:TABLE|INDEX))\b/i;

const noSqlDdlPlugin = {
  rules: {
    "no-sql-ddl-in-ts": {
      meta: {
        type: "problem",
        docs: {
          description:
            "Proíbe DDL SQL (ALTER/CREATE/DROP TABLE|INDEX) em JS/TS; alterações de schema devem ir em src-tauri/migrations/.",
        },
        schema: [],
      },
      create(context) {
        const check = (node, text) => {
          if (SQL_DDL_RE.test(text)) {
            context.report({
              node,
              message:
                "Schema DDL (ALTER/CREATE/DROP TABLE|INDEX) é proibido no JS/TS. Crie uma migration em src-tauri/migrations/ e registre em app_migrations() (src-tauri/src/lib.rs).",
            });
          }
        };
        return {
          Literal(node) {
            if (typeof node.value === "string") check(node, node.value);
          },
          TemplateLiteral(node) {
            check(
              node,
              node.quasis.map((q) => q.value.raw).join(" "),
            );
          },
        };
      },
    },
  },
};

export default defineConfig(
  globalIgnores([
    "dist",
    "src-tauri",
    "node_modules",
    "src/core/infrastructure/bindings.ts",
  ]),
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_" },
      ],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: { local: noSqlDdlPlugin },
    rules: {
      "local/no-sql-ddl-in-ts": "error",
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/core/**"],
    // Fronteira: fora de src/core, ninguém importa adapters de infraestrutura
    // nem abre internos de core — a API pública é o barrel "@/core".
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@/core/infrastructure",
                "@/core/infrastructure/**",
                "**/core/infrastructure/**",
              ],
              message:
                "Adapters de infraestrutura só são conhecidos dentro de src/core (ver src/core/container.ts).",
            },
            {
              group: [
                "@/core/domain",
                "@/core/domain/**",
                "@/core/application",
                "@/core/application/**",
                "**/core/domain/**",
                "**/core/application/**",
              ],
              message:
                'Importe pela API pública: import { ... } from "@/core".',
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/core/domain/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/*", "@/**"],
              message: "O domínio não depende de nada fora de src/core/domain.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/core/application/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/*", "@/**", "**/infrastructure/**"],
              message:
                "Use cases dependem apenas do domínio (interfaces e entidades).",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: { local: noSqlDdlPlugin },
    rules: {
      "local/no-sql-ddl-in-ts": "error",
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/core/**"],
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "react-hooks/set-state-in-effect": "error",
    },
  },
);
