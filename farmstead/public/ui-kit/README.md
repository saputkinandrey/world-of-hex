# User-supplied Farmstead interface artwork

All PNG files are copied byte-for-byte from the user-provided archives:

- `icon/<number>.png`: `FREE icon collection-20261212T223827Z-1-001.zip`, 256 px exports.
- `menu/<number>.png`: `Game Menu-20261212T223828Z-1-001.zip`, 1x exports.
- `border/<number>.png`: `Game info and dialogue border-20261212T223826Z-1-001.zip`.

The UI reuses neutral frames, buttons, textures and icons. Russian text stays
accessible HTML; the English text images are not used. CSS slicing/scaling
preserves the supplied artwork. No generated interface images or new SVG
icons are used. Map terrain art is the existing `TerrainArt` component.
