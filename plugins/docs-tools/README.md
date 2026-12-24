# docs-tools

![Version](https://img.shields.io/badge/version-1.3.1-blue)
![License](https://img.shields.io/badge/license-Apache--2.0-green)

MDX content validation and review tools for f5-sales-demo
documentation repositories.

**[Full documentation](https://f5-sales-demo.github.io/marketplace/plugins/docs-tools/)**

## Installation

```text
/plugin install docs-tools@f5-sales-demo-marketplace
```

Or add to `.claude/settings.json`:

```json
{
  "enabledPlugins": [
    "docs-tools@f5-sales-demo-marketplace"
  ]
}
```

## Skills

### content-reviewer

Canonical invocation: `skill://docs-tools:content-reviewer`.

Automatically reviews MDX files for common errors that cause
Astro/Starlight build failures:

1. **Frontmatter validation** — checks for required fields
   (`title`, `sidebar.order`, hero fields on splash pages)
2. **MDX syntax pitfalls** — bare `<` characters, unescaped
   `{}` braces, curly braces in filenames
3. **Import validation** — allowlist of valid import sources
   and named exports
4. **Component attributes** — required props for Screenshot,
   Aside, Code, LinkCard, and others
5. **Image references** — verifies referenced images exist
   in `docs/images/`
6. **Document links** — verifies local page destinations independently of image references
7. **Structure checks** — `docs/index.mdx` exists, image
   dirs are clean
8. **Export/Code block validation** — variables used in
   `<Code code={var}>` have matching `export const`

## Commands

### /review-mdx

Run a full MDX content review on the current repository:

```text
/docs-tools:review-mdx
/docs-tools:review-mdx docs/overview.mdx
/docs-tools:review-mdx docs/**/*.mdx
```

Findings are grouped by severity: ERROR, WARNING, INFO.
