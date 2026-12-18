# Minifolks resident sprites

Imported from the user-provided `MinifolksVillagers.7z` and
`MinifolksVillagers2.7z`. Original PNG names and directory structures are retained
under `public/characters/minifolks/pack-01` and `pack-02`.

- Pack 01: 10 character types, with and without outlines (20 sheets).
- Pack 02: 10 character types, original and blue palettes, with and without
  outlines (40 sheets), plus two 8 x 8 anvil images.
- Total: 62 PNGs. All extracted PNG bytes were compared with their archive entries.

[Preview of the 20 character types](assets/minifolks/residents-preview.png)
shows the first frame of each original-palette sheet with an outline, enlarged
3x with nearest-neighbour sampling. Both outline variants and both available
palettes remain available in the imported files.

## Catalogue

`public/characters/minifolks/catalog.json` records each file's relative path,
palette, outline variant, dimensions, frame dimensions, occupied frame positions
and SHA-256. Prepend its `baseUrl` to an entry's `path` for a browser URL.

Character sheets use a 32 x 32 grid. The anvil images are standalone props.
Coordinates are zero-based from the top left. For row `r` and column `c`, crop
`(c * frameWidth, r * frameHeight, frameWidth, frameHeight)`.
`occupiedColumnsByRow[r]` lists the nontransparent cells in that row; do not
assume every column is occupied or that an entire row is one animation.

The archives contain no animation labels, timing, direction metadata or license
file. `animationLabels` is explicitly null. Animation clips, playback speeds,
character selection and simulation roles have not been assigned by this import.
Keep nearest-neighbour rendering and integer display scales for these sprites.
