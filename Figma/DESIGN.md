# Bizpata ERP: design spec

Taken from `BeezPata.fig` and `Main Dashboard Design (1).pdf` in this folder (Figma export of 17 Dec 2026). Colors, fonts and frame names are read from the files themselves. Sizes and corner radii are approximate, measured by eye from the PDF.

## Frames in the Figma file

| Frame | What it is |
|---|---|
| Main Dashboard Design | The dashboard in the PDF: sidebar plus a 3-column card grid |
| Dashboard | A wider desktop version of the same dashboard (only seen as a thumbnail so far) |

Both frames use the same structure: `Main Content Area` > `Main Bento Grid`.

## Fonts

| Font | Use | Weights used |
|---|---|---|
| Inter | Body text, labels, nav, numbers in cards | Regular, Medium, Semi Bold, Bold |
| Plus Jakarta Sans | Headings ("Welcome, Tariqul", card titles) | Semi Bold, Bold |
| JetBrains Mono | Codes and amounts in rows (`BP-C14`, `BDT 1,25,000`, chart tooltip) | Regular, Medium |

No Bangla font is set in the file, so Bangla text (বীজপাতায় আপনাকে স্বাগতম) falls back to the system font. Pick one before building, for example Hind Siliguri or Noto Sans Bengali.

## Colors

| Role | Hex | Where it appears |
|---|---|---|
| Page background | `#F7F2E7` | Behind everything (warm cream) |
| Card surface | `#FFFFFF` | Main cards |
| Inner surface | `#FBF8F1` | Nav buttons, approval rows, variety rows, sidebar panels |
| Border | `#E5DEC9` | Card and button outlines (warm beige) |
| Divider | `#E4E4E7` | Thin separators |
| Text, primary | `#18181B` | Headings, big numbers |
| Text, secondary | `#52525B` | Labels, descriptions |
| Text, muted | `#71717A` | Axis labels, hints |
| Primary (dark green) | `#166534` | Approve, View Ledger, See All, Rabi Season pill, positive % |
| Brand (leaf green) | `#6CA61D` | Logo, active nav item, "Part 0X" chips, Live Stock pill |
| Accent amber | `#E5A93C` | Orders line, Woo & COD bar |
| Accent purple | `#6D5BD0` | Profit line, Field App bar |
| Danger | `#DC2626` | Decline buttons |
| Warm tint | `#FDF6EC` / `#F5E4C8` | Revenue tile background / icon circle |
| Purple tint | `#F3EEFF` / `#E2D6FE` | Orders tile background / icon circle |
| Teal tint | `#EAF9FA` / `#CBEFF2` | Stock tile background / icon circle |

## Layout

- **Left icon rail**: narrow column of square icon buttons, with Settings and Log out at the bottom.
- **Sidebar** (about 170px): logo card ("বীজপাতা", tagline কৃষকের আস্থা, "ERP System" chip), then 10 nav items as outlined pill buttons. Settings and the user card (avatar initials, name, role · location, Log out) sit at the bottom.
- **Top bar**: welcome card on the left. On the right, a pill group with Live Stock · QC alerts, the EN / বাংলা switch, the season countdown and a notification bell with a count badge.
- **Main grid**: 3 columns of cards, each tagged "Part 01" to "Part 07".

## Navigation items

Dashboard · WooCommerce & COD · Sales & Dispatch · Packing & Repacking · Seed Lots & QC · Purchase & LC · Accounting & Books · CRM & SIP Calls · Sowing Calendar · HR (Rise Nova) & Tasks · Settings

## Dashboard cards

| Part | Card | Contents |
|---|---|---|
| 01 | Sales Overview | 3 stacked tiles: today's revenue (warm), total orders (purple), real stock in kg (teal). Each has a % change or a status line. |
| 02 | Sales | Total, this month and today counts, a growth line, View Ledger button |
| 03 | Approvals | List of requests (dealer credit, order cart, LC, AI sowing suggestion), each with Approve / Decline |
| 04 | Orders Overview | Line chart Jan–Oct, Orders (amber) vs Profit (purple), hover tooltip |
| 05 | Sales Analytics | Today / Weekly toggle, donut chart by channel, 3 channel rows with progress bars |
| 06 | Top Varieties (kg) | Seed varieties with kg sold, lot status, germination %, lot code chip, See All |
| 07 | Operations & AI | Courier and payment partner logos, 3 figure tiles (import LCs, packing, receivables), "Ask the ERP" with quick-prompt chips and an answer box |

## Components

- **Cards**: white, 1px `#E5DEC9` border, radius about 20px, padding about 16px.
- **Inner rows and tiles**: `#FBF8F1` or a tint, 1px border, radius about 12–14px.
- **Part chip**: small pill, `#6CA61D` background, white Semi Bold text.
- **Buttons**: fully rounded pills. Primary is `#166534` with white text. Danger is `#DC2626` with white text. Secondary is outlined.
- **Code chip**: JetBrains Mono, white pill with a border (for lot codes like `BP-C14`).
- **Status pills** in the top bar: dark green filled, or outlined.

## Content rules

- Money is in BDT with South Asian grouping: `4,82,500`, `18,40,000`. Use `L` for lakh in compact figures (`BDT 4.82L`).
- The interface is bilingual (English and Bangla) with a switch in the top bar.
- Seed-business terms appear throughout: Rabi season, seed lots, germination %, retest due, FIFO stock, dealers, COD.

## Partner logos (inside `BeezPata.fig`, folder `images/`)

Couriers: Pathao, Sundarban, Steadfast, REDX. Payments: bKash, Nagad, Rocket, upay.
