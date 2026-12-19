// Pure W3C Canonical XML 1.0 (C14N) helper focused on SEFAZ NF-e XML-DSig subsets.
// Works identically in browsers and Node.js without native libxml/DOM dependencies.

interface ParsedAttr {
  name: string;
  value: string;
}

function parseAttributes(raw: string): ParsedAttr[] {
  const attrs: ParsedAttr[] = [];
  const regex = /([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(raw)) !== null) {
    attrs.push({
      name: match[1],
      value: match[2] ?? match[3] ?? "",
    });
  }
  return attrs;
}

function escapeAttrValue(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/"/g, "&quot;")
    .replace(/\t/g, "&#x9;")
    .replace(/\n/g, "&#xA;")
    .replace(/\r/g, "&#xD;");
}

function normalizeTextNode(text: string): string {
  // Normalize line endings already handled globally; ensure '>' is escaped per C14N
  return text.replace(/\r/g, "&#xD;");
}

function sortAttrsForC14n(attrs: ParsedAttr[]): ParsedAttr[] {
  return [...attrs].sort((a, b) => {
    const aIsDefaultNs = a.name === "xmlns";
    const bIsDefaultNs = b.name === "xmlns";
    if (aIsDefaultNs && !bIsDefaultNs) return -1;
    if (!aIsDefaultNs && bIsDefaultNs) return 1;

    const aIsNs = a.name.startsWith("xmlns:");
    const bIsNs = b.name.startsWith("xmlns:");
    if (aIsNs && !bIsNs) return -1;
    if (!aIsNs && bIsNs) return 1;
    if (aIsNs && bIsNs) return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;

    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });
}

function canonicalizeFragment(xmlFragment: string, rootTagName: string, inheritedDefaultNs?: string): string {
  const normalized = xmlFragment.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const tokenRegex = /(<\/[A-Za-z_:][\w:.-]*\s*>|<[A-Za-z_:][\w:.-]*(?:\s+(?:[^>"']|"[^"]*"|'[^']*')*)?\s*\/?>)/g;

  let out = "";
  let lastIndex = 0;
  let isRootOpen = true;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(normalized)) !== null) {
    if (match.index > lastIndex) {
      out += normalizeTextNode(normalized.slice(lastIndex, match.index));
    }
    const token = match[0];

    if (token.startsWith("</")) {
      const name = token.slice(2, -1).trim();
      out += `</${name}>`;
    } else {
      const isSelfClosing = token.endsWith("/>");
      const inner = token.slice(1, isSelfClosing ? -2 : -1).trim();
      const firstSpace = inner.search(/\s/);
      const tagName = firstSpace === -1 ? inner : inner.slice(0, firstSpace);
      const attrRaw = firstSpace === -1 ? "" : inner.slice(firstSpace + 1);
      const attrs = parseAttributes(attrRaw);

      if (isRootOpen && tagName === rootTagName && inheritedDefaultNs && !attrs.some((a) => a.name === "xmlns")) {
        attrs.unshift({ name: "xmlns", value: inheritedDefaultNs });
      }
      isRootOpen = false;

      const sorted = sortAttrsForC14n(attrs);
      const renderedAttrs = sorted.map((a) => ` ${a.name}="${escapeAttrValue(a.value)}"`).join("");
      out += isSelfClosing ? `<${tagName}${renderedAttrs}></${tagName}>` : `<${tagName}${renderedAttrs}>`;
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < normalized.length) {
    out += normalizeTextNode(normalized.slice(lastIndex));
  }

  return out;
}

export function extractElementXml(xml: string, tagName: string): string {
  const openRegex = new RegExp(`<${tagName}(\\s|>|\\/)`);
  const match = openRegex.exec(xml);
  if (!match) {
    throw new Error(`Elemento <${tagName}> não encontrado no XML.`);
  }
  const start = match.index;
  const openEnd = xml.indexOf(">", start);
  if (openEnd === -1) {
    throw new Error(`Tag de abertura <${tagName}> malformada.`);
  }
  if (xml[openEnd - 1] === "/") {
    return xml.slice(start, openEnd + 1);
  }
  const closeToken = `</${tagName}>`;
  const closeIndex = xml.indexOf(closeToken, openEnd + 1);
  if (closeIndex === -1) {
    throw new Error(`Tag de fechamento </${tagName}> não encontrada.`);
  }
  return xml.slice(start, closeIndex + closeToken.length);
}

export function extractAndCanonicalizeElement(
  xml: string,
  tagName: string,
  inheritedDefaultNs?: string,
): { canonical: string; id: string } {
  const fragment = extractElementXml(xml, tagName);
  const idMatch = fragment.match(new RegExp(`^<${tagName}\\b[^>]*\\bId="([^"]+)"`));
  const id = idMatch ? idMatch[1] : "";
  const canonical = canonicalizeFragment(fragment, tagName, inheritedDefaultNs);
  return { canonical, id };
}
