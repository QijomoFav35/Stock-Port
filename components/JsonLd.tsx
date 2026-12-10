/** Structured data for search engines (schema.org JSON-LD). Server component, no client JS. */
export default function JsonLd({ data }: { data: Record<string, unknown> }) {
  // Escape "<" so a value can never close the script tag.
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}
