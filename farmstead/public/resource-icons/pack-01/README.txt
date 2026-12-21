YOUR MAJESTIES PARADE STUDIO
Wayreeve Provisions - Pack 01
Fantasy Resource Icons (32x32)
Version 1.0.0 - November 26, 2026
Tier: Free Basic, 24 icons

Classic fantasy RPG inventory icons for crafting, gathering and
trading systems: ores, timber, farm goods, worked materials, tools
and containers. Drawn in a three-quarter (2.5D) item view with a
single light source from the upper left.


1. WHAT IS IN THIS ZIP
---------------------------------------------------------------------
  icons/        One transparent PNG per icon, 32x32 px, named
                res_001.png, res_002.png, ... The ID never changes
                between versions, so updates will not break your
                references.
  atlas.png     Every icon in this tier on one sheet, laid out on a
                32x32 grid, 6 columns wide, no padding or spacing.
                Free tier: 192 x 128 px.
  atlas.json    Frame coordinates for atlas.png (see section 3).
  README.txt    This file.
  LICENSE.txt   What you may and may not do with the icons.

Native size:  32 x 32 px. Every pixel is either fully opaque or fully
              transparent (no soft edges).
Palette:      23 colours plus transparency, shared by every icon in
              the pack, so mixed icons always match.

Icon list (free tier):
  Raw materials : iron ore, copper ore, coal lump, stone block,
                  clay lump, timber log
  Farm goods    : grain sheaf, wool bundle, raw hide, herb bundle,
                  salt pile, fish
  Worked goods  : iron ingot, copper ingot, cut plank, brick,
                  flour sack, cloth bolt, leather roll, rope coil
  Tools         : pickaxe, felling axe, smith hammer
  Containers    : supply crate

A larger 144-icon full tier is planned. It will include these 24
icons, so it adds 120 new designs rather than 144.


2. SCALING
---------------------------------------------------------------------
Scale only by whole numbers (2x, 3x, 4x ...) with nearest-neighbour
filtering. Smooth or fractional scaling blurs the pixel edges.


3. ATLAS.JSON FORMAT
---------------------------------------------------------------------
  {
    "image": "atlas.png",
    "cell": 32,
    "columns": 6,
    "frames": {
      "res_001": { "x": 0,  "y": 0, "w": 32, "h": 32 },
      "res_002": { "x": 32, "y": 0, "w": 32, "h": 32 },
      ...
    }
  }
x and y are the top-left pixel of the icon in atlas.png. w and h are
always 32.


4. IMPORTING INTO GODOT 4
---------------------------------------------------------------------
Import status: these steps have not yet been tested in a live Godot
project. They follow Godot 4's documented settings.

a) Keep pixels sharp (do this first)
   Project > Project Settings > turn on "Advanced Settings" (top
   right) > Rendering > Textures > Canvas Textures >
   Default Texture Filter = Nearest.
   To change one node only, set its Texture Filter property to
   Nearest in the Inspector instead.

b) Single icons
   Copy the icons/ folder into your project and drag any PNG onto a
   Sprite2D, TextureRect or Button icon slot.

c) From the atlas
   1. Copy atlas.png (and atlas.json) into your project.
   2. In the FileSystem dock, right-click > New Resource >
      AtlasTexture. Set Atlas = atlas.png.
   3. Set Region to the x, y, w, h of the icon from atlas.json,
      e.g. iron ingot res_013 = x 0, y 64, w 32, h 32.
   4. Save the AtlasTexture and use it anywhere a Texture2D is
      accepted.
   Godot does not read atlas.json by itself; it is there so you (or a
   small script) can look up each region.

d) Display size
   For UI, show icons at 32, 64, 96 or 128 px (whole multiples).


5. OTHER ENGINES
---------------------------------------------------------------------
The files are plain PNG and JSON and load in any engine that reads
PNG. Use nearest/point filtering and no texture compression.


6. PRODUCTION DISCLOSURE
---------------------------------------------------------------------
These icons were made with an AI assistant (Anthropic's Claude). The
AI wrote and revised the pixel grids over several review rounds, and
every icon was checked by automated tools for size, transparency and
the shared palette. In version 1.0.0 the icons have not yet been
hand-edited by a person. A hand-correction pass is planned for a
later update and will be noted in the changelog.


7. SUPPORT AND CONTACT
---------------------------------------------------------------------
Questions, bugs, missing icons or requests: leave a comment on the
itch.io page at
  https://yourmajestiesparade.itch.io/wayreeve-provisions


8. CHANGELOG
---------------------------------------------------------------------
1.0.0 - November 26, 2026 - First release: 24 icons (free tier).


(c) 2026 Your Majesties Parade Studio. See LICENSE.txt.
