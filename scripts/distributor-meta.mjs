// Create initial HTML for link unfurlers that do not execute React.
// Reuse the current build's scripts, styles, favicons and social image.
import { readFile, writeFile } from "node:fs/promises";

const title = "Distributors | TiltShield";
const description = "Review TiltShield distributor terms and apply for distributor pricing. The minimum opening order is 1,000 covers. Have your resale certificate ready.";
const url = "https://www.tiltshieldusa.com/distributors";
const source = new URL("../dist/index.html", import.meta.url);
const html = (await readFile(source, "utf8"))
  .replace(/<title>[^<]*<\/title>/i, "<title>" + title + "</title>")
  .replace(/<meta\s+(?:name|property)="(?:description|og:description|twitter:description)"[^>]*>/gi,
    tag => tag.replace(/content="[^"]*"/i, 'content="' + description + '"'))
  .replace(/<meta\s+(?:name|property)="(?:og:title|twitter:title)"[^>]*>/gi,
    tag => tag.replace(/content="[^"]*"/i, 'content="' + title + '"'))
  .replace(/<meta\s+property="og:url"[^>]*>/i, '<meta property="og:url" content="' + url + '" />')
  .replace(/<link\s+rel="canonical"[^>]*>/gi, "")
  .replace("</head>", '  <link rel="canonical" href="' + url + '" />\n  </head>');
if (!html.includes("<title>" + title + "</title>") || html.split(description).length !== 4 ||
    !html.includes('property="og:url" content="' + url + '"'))
  throw new Error("Recheck the distributor page metadata against index.html.");
await writeFile(new URL("distributors.html", source), html);
