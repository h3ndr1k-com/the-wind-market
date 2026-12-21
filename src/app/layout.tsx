import type { Metadata } from "next";
import Script from "next/script";
import localFont from "next/font/local";
import { DeferredSpotlightCursor, DeferredWindTipPanel } from "./_deferred-globals";
import { ThemeProvider } from "@/components/theme-provider";
import { SportModeProvider } from "@/components/providers/sport-mode-provider";
import { ProfileProvider } from "@/hooks/useProfile";
import { RequireProfile } from "@/components/providers/require-profile";
import { SkipLink } from "@/components/layout/skip-link";
import { AuthHashRedirect } from "@/components/auth/auth-hash-redirect";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { JsonLd } from "@/components/seo/json-ld";
import { MaterialSymbols } from "@/components/seo/material-symbols";
import { organizationSchema, websiteSchema } from "@/lib/seo";
import { SITE_URL } from "@/lib/site-url";
import "./globals.css";
import { spotCountLabel } from "@/lib/spot-count";

// SpotlightCursor + WindTipPanel are decorative — never the LCP element and
// never visible above the fold on initial paint. Deferred via a client-only
// wrapper (_deferred-globals.tsx) because Next 16 disallows next/dynamic with
// ssr:false in Server Components.

// Self-hosted latin cuts (vendored under src/fonts/) so `next build` does not
// fetch fonts.google.com / gstatic at compile time — that fetch flakes in CI
// (`next/font` TypeError on a null CSS URL match).
const inter = localFont({
  src: "../fonts/Inter-latin.woff2",
  variable: "--font-inter",
  weight: "400 700",
  display: "swap",
});

const spaceGrotesk = localFont({
  src: "../fonts/SpaceGrotesk-latin.woff2",
  variable: "--font-space-grotesk",
  weight: "500 700",
  // optional: skip a late headline swap that reflows the hero (CLS).
  display: "optional",
});

const GA_ID = process.env.NEXT_PUBLIC_GA_ID;

// Material Symbols icon-font stylesheet. The icon_names subset is auto-managed
// by scripts/check-icon-names.mjs (predev/prebuild), which regex-rewrites the
// `icon_names=...` segment in this file — keep this a literal string here.
// Loaded non-render-blocking via <MaterialSymbols> (see that component).
// opsz/wght/GRAD pinned static, but FILL kept variable (0..1): StarRating and
// community stars set 'FILL' 1 via font-variation-settings, which is a no-op
// unless the axis ships. With the icon_names subset the FILL range costs ~0
// bytes (~10KB either way); the old 96KB-vs-14KB blowup was the FULL glyph set
// with all axes variable — never re-pin FILL without re-measuring.
const MATERIAL_SYMBOLS_HREF =
  "https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@24,400,0..1,0&icon_names=account_circle,add,add_circle,add_road,air,apartment,arrow_back,arrow_forward,arrow_outward,calendar_month,calendar_today,chat_bubble,check_circle,chevron_left,chevron_right,close,cloud_off,dark_mode,date_range,delete,directions_boat,directions_bus,directions_car,dynamic_feed,edit,error,event,event_busy,event_repeat,expand_less,expand_more,explore,favorite,filter_alt_off,flight,flight_class,flight_takeoff,forum,groups,history,home,hotel,insights,kitesurfing,language,light_mode,local_offer,location_on,login,logout,mail,map,navigation,north_east,notifications,notifications_active,open_in_new,partly_cloudy_day,payments,person,phone,photo_camera,pin_drop,place,progress_activity,public,rate_review,refresh,rocket_launch,route,rss_feed,sailing,save,savings,search,send,settings,share,snooze,speed,star,star_half,sunny,thumb_up,travel,travel_explore,trending_up,tune,warning,waves,zoom_in,zoom_out&display=swap";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "The Wind Market — Find Wind, Book Trips",
    template: "%s — The Wind Market",
  },
  description:
    `Find the best wind for your money. We track wind consistency, local costs, and water conditions across ${spotCountLabel()} global spots.`,
  applicationName: "The Wind Market",
  keywords: [
    "kitesurfing",
    "kiteboarding",
    "wing foiling",
    "windsurfing",
    "wind forecast",
    "kite spots",
    "kite travel",
    "kite trip planner",
    "best wind",
  ],
  authors: [{ name: "The Wind Market" }],
  openGraph: {
    type: "website",
    siteName: "The Wind Market",
    title: "The Wind Market — Find Wind, Book Trips",
    description:
      `Find the best wind for your money. Wind forecasts + flight prices across ${spotCountLabel()} global kite, wing, and windsurf spots.`,
    url: SITE_URL,
    locale: "en_US",
    // og:image is emitted by the file-based convention (src/app/opengraph-image.png).
  },
  twitter: {
    card: "summary_large_image",
    title: "The Wind Market — Find Wind, Book Trips",
    description:
      `Find the best wind for your money. Wind forecasts + flight prices across ${spotCountLabel()} global kite, wing, and windsurf spots.`,
    // twitter:image falls back to og:image (opengraph-image.png) via Twitter's crawler.
  },
  robots: {
    index: true,
    follow: true,
  },
  verification: { google: process.env.NEXT_PUBLIC_GSC_VERIFICATION },
  icons: {
    icon: "/favicon.ico",
  },
};

// Pre-hydration script: applies the user's theme AND reserves the profile-
// banner space before first paint. Without the banner reserve, RequireProfile
// adds the 44px space via useEffect AFTER paint, and the user sees <main>
// jump down on every navigation. Keep the exempt-path list in sync with
// require-profile.tsx.
const themeScript = `
(function(){
  var t = localStorage.getItem('theme');
  if (t === 'light') {
    document.documentElement.classList.remove('dark');
    document.documentElement.classList.add('light');
    document.documentElement.style.colorScheme = 'light';
    document.documentElement.style.background = '#f8f9ff';
  }
  try {
    var path = window.location.pathname;
    var exempt = ['/profile', '/login', '/welcome', '/auth', '/privacy', '/terms', '/safety', '/support', '/photo-credits', '/api'];
    for (var i = 0; i < exempt.length; i++) {
      if (path === exempt[i] || path.indexOf(exempt[i] + '/') === 0) return;
    }
    var raw = localStorage.getItem('kite_user_profile');
    var needsBanner = true;
    if (raw) {
      var p = JSON.parse(raw);
      if (p && p.completedAt) needsBanner = false;
    }
    // Supabase sets sb-<project-ref>-auth-token cookies on signed-in browsers.
    // If one is present we have a returning authed user whose profile will
    // resolve from the DB shortly — suppress the "complete your profile"
    // banner-reserve so they don't see a false-positive flash for the 1.5–3s
    // it takes the client to validate the cookie and load the profile row.
    // Pure pre-hydration optimization: useProfile still owns the final banner
    // state once mounted.
    if (needsBanner && document.cookie.indexOf('sb-') !== -1 && /sb-[^=]+-auth-token/.test(document.cookie)) {
      needsBanner = false;
    }
    // New visitors get the welcome bar for their first 2 visits (30 min gap),
    // then only the nav button (profilePromptMode in require-profile.tsx).
    var last = Number(localStorage.getItem('kite_profile_welcome_last') || 0);
    var inVisit = last > 0 && Date.now() - last < 30 * 60 * 1000;
    if (needsBanner && !inVisit
        && Number(localStorage.getItem('kite_profile_welcome_visits') || 0) >= 2) {
      needsBanner = false;
      document.documentElement.setAttribute('data-profile-prompt', 'button');
    }
    if (needsBanner) document.documentElement.setAttribute('data-profile-banner', 'true');
  } catch(e) {}
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className="dark"
      data-scroll-behavior="smooth"
      style={{ colorScheme: "dark", background: "#0e131e" }}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <script
          {...{ nowprocket: "", "seraph-accel-crit": "1" }}
          data-noptimize="1"
          data-cfasync="false"
          data-wpfc-render="false"
          data-no-defer="1"
          data-cmp-ab="2"
          dangerouslySetInnerHTML={{
            __html: `(function () {
              var script = document.createElement("script");
              script.async = 1;
              script.setAttribute("data-cmp-ab","2");
              script.src = 'https://emrldco.com/NTMxNDY1.js?t=531465';
              document.head.appendChild(script);
            })();`,
          }}
        />
        {/* Establish the Google Fonts connections up front so the icon-font
            fetch isn't delayed by a cold TLS handshake. gstatic needs
            crossOrigin because the woff2 is a CORS request. */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        {/* Material Symbols icon font. Preloaded (non-render-blocking) and
            swapped to a stylesheet on load (see MaterialSymbols) so it never
            blocks first paint but still fetches during HTML parse; <noscript>
            keeps icons rendering for JS-disabled crawlers. */}
        <MaterialSymbols href={MATERIAL_SYMBOLS_HREF} />
        <noscript>
          <link href={MATERIAL_SYMBOLS_HREF} rel="stylesheet" />
        </noscript>
        <JsonLd data={[organizationSchema(), websiteSchema()]} />
      </head>
      <body
        className={`${inter.variable} ${spaceGrotesk.variable} font-body antialiased text-on-surface selection:bg-primary/30`}
      >
        <SkipLink />
        <AuthHashRedirect />
        <ThemeProvider>
          <SportModeProvider>
            <ProfileProvider>
              <DeferredSpotlightCursor />
              <div id="main-content" tabIndex={-1}>
                <RequireProfile>{children}</RequireProfile>
              </div>
              <DeferredWindTipPanel />
            </ProfileProvider>
          </SportModeProvider>
        </ThemeProvider>
        <Analytics />
        <SpeedInsights />
        {GA_ID && (
          <>
            {/* afterInteractive, not lazyOnload: gtag.js is already async so it
                never blocks LCP, and afterInteractive fires reliably right
                after hydration. lazyOnload waits for full browser idle, which
                a page with constant background polling (deals price fetches)
                can defer indefinitely — under-counting short sessions. */}
            <Script
              src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`}
              strategy="afterInteractive"
            />
            <Script id="ga4" strategy="afterInteractive">
              {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', '${GA_ID}');`}
            </Script>
          </>
        )}
      </body>
    </html>
  );
}
