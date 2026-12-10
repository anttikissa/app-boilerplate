# Crumb Oy: Company Bible

This document defines the company, product, market, finances, offices, and culture of **Crumb**, the fictional Helsinki startup whose internal chat history seeds the Hello app. Every date in this bible runs from Monday 2026-06-15 through Tuesday 2026-12-08 (cutoff around 13:30 Helsinki time).

## Identity and mission

- **Legal name:** Crumb Oy (founded June 2026 in Helsinki, Finland).
- **Domain:** `crumb.fi` (the team later argues in `#marketing` over buying `getcrumb.ai` and keeps `crumb.fi`).
- **One-liner:** Demand forecasting for bakeries and cafes: "Bake the right amount, waste less bread."
- **Category:** Pure B2B software. Crumb ships zero hardware, zero smart scales, and zero cameras.
- **Core thesis:** Craft bakeries and cafe chains routinely waste 12 to 18 percent of their daily bake, or they sell out of their highest-margin pastries by 13:30. Predicting morning dough volume cuts waste by 4 to 6 percentage points and pays for the subscription within four days of saved butter, flour, and baker labor.

## Product evolution

Crumb starts as a pragmatic bakery operations tool and evolves into an explainable AI forecasting platform over six months.

### Version 1: Statistical bake sheets (June to August 2026)

- Connects to bakery and cafe POS exports: Kassamagneetti, Zettle, Lightspeed, Winpos, Square, and Revel, plus manual CSV upload for older cash registers.
- Collects end-of-day leftover and stockout counts through a two-minute mobile web form that the closing shift taps at 17:00.
- Pulls hourly weather forecasts from the Finnish Meteorological Institute (FMI) and a curated calendar of Finnish public holidays, school breaks, and payday Fridays.
- Generates a **04:00 bake sheet** each morning. Early versions show raw unit estimates (leading to the infamous "47.3 korvapuusti" incident in July); from late July onward, Crumb rounds predictions to actual **tray sizes** (12, 16, or 24 pieces) and **dough batch weights** in kilograms.
- Uses a transparent gradient-boosted regression and seasonal baseline model (LightGBM-style). It works well on core SKUs like rye bread and cinnamon buns, but struggles with rotating seasonal pastries, sudden summer heatwaves, and central commissaries supplying multiple cafes.

### Version 2: The AI forecast pivot and explanation layer (September to December 2026)

- In late August, investors press the founders on their AI roadmap while pilot bakers complain that they ignore forecast numbers they do not understand.
- Crumb runs an internal September bake-off comparing classical gradient boosting, pretrained time-series foundation models (Chronos and TimesFM), and a hybrid architecture.
- The winning architecture combines a hierarchical probabilistic forecaster (supporting central bakehouse plus multi-site retail shops) with a strictly grounded **LLM explanation and local-event layer**.
- Each morning bake sheet now includes a one-sentence plain explanation beside major swings, such as: "Cardamom buns -22% vs last Tuesday: heavy rain forecast 07:00-11:00 and Helsinki autumn school break begins."
- The explanation layer wins baker trust far faster than raw accuracy gains alone. Internal debates continue through December over grounding rules (after an early prototype hallucinates a non-existent concert in Kallio), sparkle icons in the UI, and how boldly marketing can describe the model at Slush.
- In October and November, Crumb adds offline caching for basement bakery tablets, multi-currency invoicing (EUR and SEK), and Swedish holiday calendars for its first Stockholm pilot.

## Business model and pricing

Crumb sells recurring B2B SaaS subscriptions billed monthly or annually.

- **Artisan (single shop):** Piloted free for 30 days or at EUR 99/month in summer; list price set to EUR 149/month in August, then raised to EUR 179/month for new signups in October.
- **Chain (3 to 15 cafes plus central bakehouse):** EUR 119 per retail location per month plus EUR 290/month for the commissary allocation module.
- **Enterprise (grocery in-store bakeries):** Custom annual pricing starting around EUR 2,500/month, first scoped during November discovery with Pohjola Ruoka.

### Revenue and traction trajectory

- **July 2026:** 2 unpaid pilots, EUR 0 MRR.
- **August 2026:** 3 active pilots, first paid conversion (Kallio Pullapaja at EUR 198/month for 2 shops).
- **September 2026:** 5 paying shops across 3 customers, ~EUR 1,100 MRR.
- **October 2026:** 14 paying shops (first churn from Kahvila Kuura offset by Herttoniemi Bageri and Leipomo Aura-Maki annual upgrade), ~EUR 2,900 MRR.
- **November 2026:** 22 paying shops including first Swedish pilot (Bageri Solen in Stockholm), ~EUR 4,800 MRR; 40+ inbound leads from Slush.
- **Early December 2026:** 26 paying shops (~EUR 5,700 MRR) plus active enterprise evaluation with Pohjola Ruoka (42 in-store bakeries).

## Customers and prospects

Real Helsinki and Finnish bakeries appear **only respectfully** as aspirational logos, friendly coffee-chat prospects, or office lunch stops. All negative events (messy POS files, late payments, angry owners, churn, stockout disputes) belong strictly to **fictional customers**.

### Real bakeries mentioned respectfully

- **Way Bakery** (Kallio): Dream early-adopter logo; Mikko and Venla buy morning bread there and have an encouraging coffee chat with the team in July.
- **Kanniston Leipomo** (Helsinki): Respected local multi-shop institution; early discovery interview helps Venla understand central-bakery crate logistics.
- **Levain** (Punavuori and Toolo), **Patisserie Teemu Aura**, **Ekberg** (Bulevardi), **Gateau**, and **Fazer Cafes**: Referenced as benchmarks for craft quality, multi-site scale, or Friday treat runs.

### Fictional customers and pilots

1. **Kallio Pullapaja** (Helsinki, 2 shops in Kallio and Vallila; owner Pertti Koskinen): Pilot #1 (July). Gruff, funny veteran baker who rejects decimal forecasts ("47.3 korvapuusti") and hates AI buzzwords, but converts to Crumb's first paying customer in August and upgrades to an annual plan in October.
2. **Sornainen Sourdough** (Helsinki, 1 shop; owner Niko): Pilot #2 (late July). Trendy sourdough spot that invents new pastries every Thursday, exposing Crumb's naive SKU matching. Stays on Artisan tier.
3. **Leipomo Aura-Maki** (Tampere, 5 shops plus central bakehouse; production lead Marja): Pilot #3 (August). First multi-site commissary customer. Sends Latin-1 semicolon Winpos CSVs with Finnish decimal commas, forcing Henri to rewrite the ingestion pipeline. Becomes a flagship paying customer.
4. **Kahvila Kuura** (Espoo, 3 shopping-mall cafes; owner Tapio): Pilot #4 (September). **Crumb's first churn (October).** The shop stops entering evening leftover counts for ten days, then blames Crumb when an unlogged youth hockey tournament empties their sandwich counter on a Saturday. Triggers an honest company-wide post-mortem.
5. **Herttoniemi Bageri** (East Helsinki, 4 shops; owner Anneli): Signs in October after testing tray-rounded forecasts and weather explanations. Cuts pastry waste by 5.4 percentage points in four weeks and becomes the featured Slush case study.
6. **Bageri Solen** (Stockholm, 6 shops; ops lead Fredrik): First international pilot (November), introduced via Sanna-Mari Lehto and Nordic Table Ventures. Forces SEK billing, Swedish holiday support (Fars dag, Lucia prep), and fuels friendly `kanelbulle` vs `korvapuusti` banter.
7. **Pohjola Ruoka** (Finland, 42 grocery in-store bakeries): Major enterprise prospect met at Slush Day 2 (November 19). Triggers a sprint on security questionnaires, SSO/audit-log expectations, and enterprise pricing in late November and December.
8. **Turku Taikina** (Turku, 2 shops): Quick post-Slush win in late November that proves Crumb can onboard a bakery remotely without a 04:30 site visit.

## Competitors

- **Afresh** (United States): Well-funded grocery fresh-food AI platform. Built for huge supermarket chains, not independent European bakeries.
- **Winnow**, **Orbisk**, and **Leanpath**: Smart scales and cameras that measure food waste after it hits the bin (mostly hotels and corporate canteens). Crumb positions itself as "prevent waste before the dough enters the oven, with no hardware to clean."
- **Too Good To Go** and **ResQ Club** (Helsinki): Consumer surplus marketplaces. Prospects constantly ask "Why not just sell leftovers on ResQ?" Crumb treats ResQ Club respectfully as a local peer: "ResQ is your parachute; Crumb makes sure you need fewer parachutes."
- **Foodtracks** (Germany): Bakery-specific forecasting competitor spotted during September competitive research; confirms European demand while Crumb bets on faster onboarding and explainable forecasts.
- **The actual #1 competitor:** "The head baker's gut feeling and a flour-dusted clipboard."

## Funding and financial timeline

- **2026-06-15:** Bootstrapped with EUR 40,000 of founder savings.
- **2026-07-24 (W06):** **Pre-seed closes at EUR 450,000** (convertible / SAFE) led by Finnish angel **Kari Salminen** and fictional Nordic food-tech micro-fund **Kallio Ventures** (partner **Sanna-Mari Lehto**).
- **2026-08-19 (W10):** **Business Finland Tempo grant (EUR 50,000)** approved for international market validation (Sweden).
- **2026-11-06 (W21):** Seed term sheet signed offline with **Nordic Table Ventures** (Stockholm/Helsinki, partner **Henrik Lindholm**). Shared with the team via in-person all-hands and restricted email only; zero details appear in Hello because guests (job candidates, contractors, advisors, and external developer `antti`) hold accounts on Crumb's Hello instance and can read every open channel.
- **2026-11-16 (W23):** **EUR 2.8M Seed round legally closes** offline (wire confirmed via email, still under embargo).
- **2026-11-18 (W23):** Seed round publicly announced at **09:00 on Slush 2026 Day 1** at Messukeskus (Slush theme: "Bet on Europe"; Day 0 is Tuesday 2026-11-17, main event Wednesday 2026-11-18 and Thursday 2026-11-19). This is the first moment the amount, investor, or press release enters Hello.

## Headquarters history and office arguments

Crumb moves twice across three distinct workspaces, and every move triggers lively debate.

1. **Nomadic phase (2026-06-15 to 2026-07-19, W01-W05):** Founders rotate between **Oodi Central Library** (fighting for 3rd-floor power outlets and whispering during bakery calls), cafes in Kallio and Kamppi, and Mikko's 42-square-meter flat on Vaasankatu where the dining table seats four only if someone sits on an IKEA stool. Olli demands quiet desks; Venla wants daylight; Mikko insists that paying rent before revenue is irresponsible.
2. **Maria 01 coworking, Kamppi/Ruoholahti (2026-07-20 to 2026-10-18, W06-W18):** Moves into a six-desk bay in Building 3 of Helsinki's famous startup campus inside the former hospital. By late September, 15 people squeeze into six desks, hallway phone booths, and the courtyard. Arguments flare over stolen USB-C monitor dongles, meeting-room booking wars, and sales calls echoing past engineers. When Aada proposes leaving, half the team defends Maria 01's cheap coffee and startup community while the other half notes they are sitting on each other's laps.
3. **Own loft office in Konepaja / Vallila (2026-10-19 to 2026-12-08, W19-W26):** Signs a 260-square-meter brick-loft space near Aleksis Kiven katu with a kitchen and access to a bookable basement sauna. New debates erupt immediately: Espoo and Lauttasaari commuters complain about tram transfers while Kallio cyclists celebrate; the concrete floors echo until felt acoustic panels arrive in W21; a fierce cold war breaks out between the EUR 120 Moccamaster faction (Olli, Jussi) and the EUR 3,400 espresso-machine faction (Mikko, Venla, Tomas). Moccamaster wins on move-in day, then a secondhand La Marzocco appears after the seed round and nobody knows how to dial in the grinder for three days.

## Culture, rituals, and running jokes

- **Finnish to English switch:** From Monday 2026-06-15 through Sunday 2026-06-28 (W01-W02), all chat runs in natural Finnish. On Monday 2026-06-29 (W03), Spanish co-founder Tomas Herrera joins and shared channels switch permanently to English. Nobody posts translations beneath messages; occasional Finnish words (`joo`, `noniin`, `kahvi`, `pullapäivä`) remain naturally in speech.
- **The 04:30 bakery ride-along:** Every new hire shadows a partner bakery at 04:30 AM within their first month and posts a bleary-eyed report in `#bread-pics`.
- **"47.3 korvapuusti":** Pertti's July reaction to unrounded forecasts becomes permanent company shorthand for any feature that is mathematically valid yet useless to a human.
- **The Weather Blame Game:** Whenever weekly forecast error (MAPE) jumps above 12 percent, someone immediately checks FMI radar and blames unpredicted Helsinki sleet.
- **Friday Pulla Tax:** Anyone returning from a bakery visit brings leftover test loaves to the kitchen. `#lunch` tracks the fate of every pistachio croissant with ruthless speed.
- **The Two Mikkos:** Hiring infrastructure engineer `mikko_t` (Mikko Toivonen) in September alongside CEO `mikko` (Mikko Virtanen) triggers immediate mix-ups before profile photos ship in late September — and even afterward, hasty `@mikko` autocomplete pings still land on `mikko_t` (`wrong mikko`).
- **Growing alongside Hello (`#hello`):** Crumb runs its own private Hello instance behind a login from day one because Hello is fast, free, and self-hostable. On day two (Tue 2026-06-16), Olli opens `#hello` as a direct vendor channel with `antti`, Hello's maker. Hello pleases its users: requested features ship within 1 to 3 story days, and Crumb immediately uses them in daily chat:
  - **Images and file attachments (shipped ~Jun 18, W01):** Venla hits the missing upload wall on day one ("laitoin sähköpostiin lol"), asks `antti` in `#hello`, and gets real image and PDF attachments two days later. From Jun 18 onward, `#design`, `#bread-pics`, and `#memes` carry real images and non-restricted PDFs attach directly in channels (confidential/embargoed docs stay offline).
  - **Display names (shipped W02):** Full names appear alongside handles from late June onward.
  - **Small quality-of-life wins:** Read-only channel previews (Jul 10, W04), type-to-focus on desktop (Aug 3, W08), scroll-position pinning (Aug 23, W10), iOS offline cache (Oct 9, W17), and the floating "What's new" update bar (Oct 29, W20).
  - **Pins, Up-arrow edit, and Search (W12-W13):** Elena gets pinned messages in early September (used for onboarding checklists, `#accounting` rules, and the Slush shift schedule); Kasper gets Up-arrow edit the next day and message search within days in mid-September.
  - **Private channels vs DMs (W14):** On Sep 16, candidate `samuli_cand` politely alerts `priya` that `#hiring-debrief` is visible in his sidebar (before private channels exist, every signed-in account on Crumb's instance — including job candidates, contractors, and advisors — can read every channel). Founders delete the leaked notes (leaving `Message deleted` tombstones) and ask `antti` for private channels and DMs. Within two days (Sep 18), `antti` ships **private channels** — private only from creation, never converted from an open channel ("Shipped private channels. Make a new private channel and invite people.") — and **declines DMs for good** ("Use a private channel with two people. One feature, not two."). Mikko renames the old open channels to `#old-hiring-debrief` and `#old-accounting`, creates fresh private `#hiring-debrief` and `#accounting`, and adds the right people; later HR and finance talk goes into newly created private channels. People grumble once about DMs and adapt.
  - **Profile photos and `@mentions` (W15):** Triggered by the Two Mikkos mix-ups, both ship in late September and appear throughout later chat.
  - **User status (W21):** Mei asks in early November before Slush; status ships within days and powers Slush coordination ("at booth B12", "at Konepaja").
  - **No custom emoji:** Unicode reactions remain Crumb's signature (`🥐` for bakery wins and approval, `🥖` for shipped code, `🔥` for incidents or hot sales wins, `🧊` for blocked work).
  - **Still open on Dec 8:** **Threads** (debated at length because they clash with inline `reply-to`; `antti` floats subchannels instead and leaves threads unshipped), plus a fresh batch of small Dec 7-8 requests waiting for the real `antti`: **Figma/link previews**, **"who reacted" list**, **unread/read markers**, **channel topics**, and **message forwarding**.
