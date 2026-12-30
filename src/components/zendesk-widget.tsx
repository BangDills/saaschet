import Script from "next/script";

// Zendesk Web Widget (brand "Celiuz AI", celiuzai.zendesk.com).
// The snippet key is public by design: it ships in the page HTML.
// NEXT_PUBLIC_ZENDESK_KEY can override it; set it to "off" to disable
// the widget without a code change. Do not remove this component when
// editing the root layout — support chat on celiuz.id depends on it.
const DEFAULT_ZENDESK_KEY = "ce42f922-d9fa-44e7-9653-297425bad6ea";

export function ZendeskWidget() {
  const key = process.env.NEXT_PUBLIC_ZENDESK_KEY ?? DEFAULT_ZENDESK_KEY;
  if (!key || key === "off") return null;
  return (
    <Script
      id="ze-snippet"
      src={`https://static.zdassets.com/ekr/snippet.js?key=${key}`}
      strategy="afterInteractive"
    />
  );
}
