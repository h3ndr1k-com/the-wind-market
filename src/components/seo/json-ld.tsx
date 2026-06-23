export type JsonLdNode = Record<string, unknown>;

// Server-rendered JSON-LD. Lives in the static HTML so crawlers and answer
// engines (Google rich results, ChatGPT/Perplexity, AI Overviews) parse the
// entity without executing JS. Accepts one node or an array of nodes.
//
// Data here is built from our own static spot/location data, never raw user
// input, but we still escape the chars that can break an inline JSON payload:
// "<" (so a stray "</script>" cannot terminate the tag - the one real XSS
// vector here) and U+2028/U+2029 (raw line/paragraph separators are invalid in
// some JS string parsers that consume the payload). Built via RegExp from
// escape sequences so no literal separator ever appears in this source file.
// No sanitizer dependency needed.
const UNSAFE = new RegExp("[<\\u2028\\u2029]", "g");

function escapeJsonForInlineScript(data: JsonLdNode | readonly JsonLdNode[]) {
  const json = JSON.stringify(data);

  if (!json) {
    return null;
  }

  return json.replace(
    UNSAFE,
    (char) => "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"),
  );
}

export function JsonLd({
  data,
}: {
  data: JsonLdNode | readonly JsonLdNode[];
}) {
  const json = escapeJsonForInlineScript(data);

  if (!json) {
    return null;
  }

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: json }}
    />
  );
}
