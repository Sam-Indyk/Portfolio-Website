# samuelindyk.com: design spec (v2)

Agreed with Sam on 2026-10-29. This replaces the v1 prototype ("stacked slides").

## v3 changes (agreed 2026-11-01, branch `v3`)

- **Descent:** the camera tips ~25° down and dives at Austin on the globe (North America facing, Texas
  map blended in), re-entry haze covers a cut to the local sky, a sunset cloud sea, then a drop
  through the clouds over real Austin terrain (USGS 3DEP + NAIP, `tools/austin_terrain.py`), levelling
  out at eye height in front of the Union. Ground runs to the horizon; no floating slab.
- **Surface:** Union close and dominant; White House and rotunda well back to either side; banner in
  deep maroon. Plaza site: Zilker Park's Great Lawn, looking west down its length into the sunset.
- **Union click:** flies inside the hall; the banner shows the motion and a gold/blue tally, the
  lecterns light gold (Yea) and blue (Nay), the leading side brighter. Five past motions rotate per
  visit; visitors vote and can change their vote; tallies in Supabase (capped per network). The panel
  carries the Union's mission in maroon and gold ("Truth through debate."), as v1 did.
- **Polytopia:** a floating island above the cloud sea replaying the real game from the replay data
  (trained agent, blue, vs. lookahead bot, red), looping. The fossil is gone.
- **Underground (pass 3, side-on):** below ground the camera never turns from the cut face. From the
  Union it slides east over the lawn to a car waiting at the top of a Loop portal ramp cut through the
  section, tracks it sideways down the ramp (the lawn falling away above, the rock layers behind),
  and lets it drive on through the portal into the tunnel (LED half-rings). Then straight down past
  survey marks to −40 m and the clearing (reception pit), where the DN600, in line with its bore and
  pipes, breaks through; the close is a side-on push-in with the closing words above. The clearing's
  control station runs the team's operator GUI (its own panel).
- **Union click-to-vote:** a maroon-and-gold sign by the walkway shows the visit's motion and "Click to
  vote"; the Union's tag carries the same call.
- **ISCR:** bigger and forward; turns toward the cursor; compute pulses across the cells and edges.
  (Laser downlinks to Earth were tried and removed at Sam's request.)
- **Loading:** the opening shows once orbit is in; scrolling stays locked until everything (including
  material textures) has loaded and been drawn once offscreen. Panel, Index and demos scroll with the
  wheel (`data-lenis-prevent`).

## v3.3 changes (2026-11-03, branch `v3.3`)

- **Ground:** the plaza moved to Zilker Park's Great Lawn (Sam's choice), so real parkland surrounds it
  and nothing is painted into the imagery. Imagery at a third, 0.6 m/px level around the plaza; masks
  from NAIP's near-infrared band put fine lawn detail on all real vegetation (no circle, no visible
  tiling) and make Lady Bird Lake reflect the sky. 3D trees stand on the imagery's own tree canopy.
- **The Loop:** tunnel 5 m across (the real 3.66 m read as too tight); the colour-changing LED rings
  wash the lining in a full rainbow that drifts along the tunnel; the cars are Model 3-like (true
  proportions, wheel arches, glasshouse, rolling aero wheels). Heading below ground, the lawn in front
  of the section peels back to the cut face so the car on the ramp stays in view.
- **The close:** the clearing is open-fronted and flush with the face (no wall seen edge-on, no rubble
  hanging on it); one continuous push-in to the closing words.
- **Vote:** Yea and Nay (stored as aye/no).
- **Phones:** touch scrolling is native (Lenis listens to no touch events there); the panel scrolls in
  its own layer and the scene pauses while it fills the screen.
- **Loading:** images decode off the main thread; the descent builds a piece per frame, then compiles
  its shaders and uploads its textures a few milliseconds per frame; fog and environment maps exist from
  the start (adding them later recompiled everything at once). No multi-second freezes in the opening.

## Loading pass (2026-12-21, branch `perf-loading`)

- **Prefetch:** an inline script in `index.html` starts every download before the JS arrives (opening
  images at high priority, then the rest of the descent at low priority once those are in);
  `src/prefetch.js` hands the bytes to the loaders, so stages no longer wait on each other's network.
- **Gate, not lock:** orbit scrolls as soon as the opening shows. Until the descent has loaded and been
  drawn once offscreen, the page ends at `GATE_T` (just before the dive), with "Loading the descent · n%"
  in the corner; progress is still measured against the full rail.
- **Overlap:** the local world is built and its shaders compiled while Austin's imagery is still
  downloading (only the texture objects are needed); Texas joins the globe once its map is uploaded.
- **Clouds:** the opening uses the 2k cloud map everywhere; desktops swap in the 4k map after the descent
  is ready.
- **Fallbacks:** the Index is written into the HTML at build time (`vite.config.js`) for crawlers and
  unfurlers; browsers without WebGL get it as the page. `og.jpg` is the link preview.

## The current machine (2026-12-29)

- The clearing's machine is the UATXcavators' current 20-inch pipe-jacking design (Sam's call), exported
  from the team's public build app by `tools/tbm_model.py`, exterior parts only. Copy stays general: no
  design figures, no competition rules. The DN600 is now the "earlier design", kept in its assembly viewer.
- The Union panel lists past events, from the public list at austinunion.org/events-1.

## Graphics pass (2026-12-29)

- **Way underground:** no ramp. From the Union the camera eases back and sinks straight down in front of
  the cut face: lawn, rock layers, then the Loop, with traffic already streaming through it.
- **Rock:** drawn as formations with wavy contacts, laminations and a pebble bed, lit from the tunnel and
  the pit; the cliff photo supplies only grain. The Loop's lining is plain pale concrete.
- **Reception pit:** cast concrete with an arched opening, string lamps, a gantry crane (desktop) and a
  stack of the machine's own steel pipes.
- **Union:** limestone, panelled walnut, uplights drawn in the stone's shader (no extra lamps), paving in
  a running bond.
- **Lawn and trees:** an even mown lawn replaces the photo near the plaza; instanced blades grow where
  the vegetation mask says lawn (90k tufts, 26k on phones). Trees have branches and lobed crowns.
- **Cars:** a real Tesla Model 3 model (wintrez, CC BY 4.0), cut from 8 MB to a compressed `tesla.bin` by
  `tools/tesla_model.mjs`; its rims roll. The credit in the Index must stay.
- Otherwise no new downloads.

## Concept

One continuous 3D scene. Scrolling moves a camera on a fixed cinematic rail
(~8 screen-heights) from low Earth orbit, down through the atmosphere, to a
surface scene at dusk, then below ground into tunnels. Work is shown as
**objects in the scene**. The page itself carries almost no text.

- **Hover** an object: bracket reticle snaps around it, with a small mono label + year.
- **Click**: the camera flies in to frame it; a slim glass panel slides in from the side
  (2–3 lines, links, "Launch demo" where one exists). Esc / click-away flies back.
- **At rest**: name (top-left), a tiny zone marker (e.g. `LOW EARTH ORBIT · 408 km`),
  an **Index** button, contact links. Nothing else.
- **Index** overlay: a clean list of everything (year · org · role) for people who want facts fast.
- **Mobile**: same descent at reduced detail; first tap = hover, second tap = open.
- No sound.

## Look

- Photoreal: real-time 3D where it is strongest (Earth, TBM, buildings), lit physically
  (PBR, environment lighting, shadows, bloom, ACES tone mapping).
- Grade follows the descent: cold blue-black in orbit → warm dusk at the surface → sodium
  amber underground. UI chrome stays neutral (white on dark, hairlines).
- Type: light neo-grotesk for the name/headlines, a serif italic for rare accents, mono for labels.
- Copy: minimalist and factual. No self-praise.

## Opening

Load straight into photoreal Earth from ~400 km, sun rising over the limb. "Samuel Indyk"
fades in, small. The ISCR satellite drifts into frame.

## Objects

### Orbit
| Object | Work | Click |
|---|---|---|
| ISCR satellite (long array of solar/compute/radiator panels) | arXiv:2604.07760 | paper link, 3 figures |
| Sky full of real Galaxy Zoo 2 galaxies | EigenGalactic | pick any galaxy → grid of its eigengalaxy components + reconstruction slider |
| Space telescope | Deblurring (Richardson–Lucy) | launch demo |
| Dragon capsule | Torchlight (Inspiration4 risk profiles) | live dashboard |

### Surface (dusk)
| Object | Work |
|---|---|
| **Austin Union chamber at the centre** (open pavilion, two lecterns facing off, AU seal banner, chairs). Most prominent object. | President, Austin Union Society |
| White House, one side (north facade, waving flag) | Policy Intern, OSTP 2025 |
| Classical rotunda, other side (nods to 8VC's temple; not a copy of their artwork) | Defense Team Intern, 8VC |

AlphaX is **not** included.

### Underground
| Object | Work |
|---|---|
| One TBM only (Claude's call): the UATXcavators DN600 microTBM rendered from the real CadQuery model, boring through rock | Team Lead & Mechanical Lead, UATXcavators (NABC 2027); launches the 3D assembly viewer |
| A finished, lit tunnel lined with cameras + network switches (what Sam built testing for) | Software Engineering Intern, The Boring Company |
| Polytopia-Zero "fossil": a board-shaped slab in the strata. Click → comes alive and replays agent games in Sam's own isometric viewer | Polytopia-Zero |

ARES / Marketplace live only in the Index.

## Status (end of first build pass)

Done and screenshot-verified at 1440×900 and 390×844:
- Orbit: physically shaded Earth over Washington at sunrise, ISCR array front-lit, telescope,
  Crew Dragon, 256 real GZ2 galaxies (any one opens its eigen-decomposition).
- Descent: atmospheric-entry flash, plane-like approach through cloud, HDR sky with matched fog.
- Surface: golden hour from behind the buildings; Union chamber (seal on pediment + banner,
  lecterns, chairs), White House with full waving flag, rotunda, leaf-card trees.
- Underground: textured Loop tunnel with cameras/switch cabinets, rock shaft, DN600 breaking
  through (real CadQuery geometry, cutterhead spinning), carved Polytopia fossil -> live replay.
- Hover reticle, fly-in panels, Index, mobile tap-to-hover.

Next review pass:
- Load weight (~30 MB on first visit): compress textures (KTX2/Basis), load the surface and
  underground stages after the opening frame, 1k HDR on slower connections.
- ISCR still reads as one flat sheet; add truss/bus detail and tilt for a sun glint.
- White House: roof detail, cornice mouldings, south-lawn context; columns need fluting.
- Union chamber interior: figures at the lecterns? (ask Sam), warmer interior bounce light.
- Rail pacing on a real trackpad/mouse wheel; check that every object is hoverable at its stop.
- Accessibility pass: keyboard focus to objects, reduced-motion path.

## Facts to use (from the résumé; keep TBC at résumé level)

- UATX B.S. Liberal Studies (STEM), 2024–2028; Founders + Lonsdale-Magaro scholarships.
- ISCR: ~500 W/kg (~5×), 16 MW / 16,000 panels, one Starship payload.
- TBC: first automated network integration testing for TBM cameras/switches; PowerShell agent +
  web app for TV displays; daily tunnel ops / gap-sensing reliability. Nothing internal.
- Polytopia-Zero: Numba engine of the current ruleset, PPO self-play with masked auto-regressive
  heads, PFSP league (94% vs ScriptedBot at it 225; 96% vs held-out OSLA at final, 6×6 smoke config).
