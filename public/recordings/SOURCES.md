# Where these recordings came from

Every file in this folder is cut down from a recording that its maker released
into the public domain under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
No credit is required. It is given anyway, because somebody carried a
vibraphone into a room and recorded every bar of it for nothing.

| File | Instrument | Source | Licence |
|---|---|---|---|
| `upright-piano.pcm` | Yamaha upright piano, medium-soft | [Versilian Community Sample Library](https://github.com/sgossner/VCSL), Versilian Studios | CC0 |
| `electric-piano.pcm` | Yamaha TX81Z "FM Piano" | Versilian Community Sample Library | CC0 |
| `kalimba.pcm` | Kalimba, Kenya | Versilian Community Sample Library | CC0 |
| `marimba.pcm` | Marimba, medium mallets | Versilian Community Sample Library | CC0 |
| `vibraphone.pcm` | Vibraphone, soft mallets | Versilian Community Sample Library | CC0 |
| `harp.pcm` | Folk harp | Versilian Community Sample Library | CC0 |
| `upright-bass.pcm` | Double bass, fingered | [Sneakybass](https://github.com/sfzinstruments/karoryfer.sneakybass), Karoryfer Samples | CC0 |
| `electric-bass.pcm` | Bass guitar, soft | [Growlybass](https://github.com/sfzinstruments/karoryfer.growlybass), Karoryfer Samples | CC0 |
| `nylon-guitar.pcm` | Nylon-string guitar | [Emilyguitar](https://github.com/sfzinstruments/karoryfer.emilyguitar), Karoryfer Samples | CC0 |
| `kit-sticks.pcm` | Jazz kit played with sticks, through the lo-fi microphone, and a shaker | [Virtuosity Drums](https://github.com/sfzinstruments/virtuosity_drums), Versilian Studios and Karoryfer Samples | CC0 |
| `kit-brushes.pcm` | Kit played with brushes | [Swirly Drums](https://github.com/sfzinstruments/karoryfer.swirly-drums), Karoryfer Samples | CC0 |
| `vinyl.pcm` | Surface noise of a record | ["Vinyl Crackle (Real)"](https://freesound.org/people/beautifuldaymonster1968/sounds/434822/) by beautifuldaymonster1968, Freesound | CC0 |
| `rain.pcm` | Rain | ["Quiet early morning rain"](https://freesound.org/people/richwise/sounds/868071/) by richwise, Freesound | CC0 |

## What was done to them

`scripts/build-recordings.ts` makes these files from the downloads. For each
instrument it keeps one take of every third or fourth note, mixes it to mono
at 22.05 kHz, trims the silence before the attack, cuts the note to a few
seconds with a fade, evens out the level, and measures how sharp or flat the
note was played so the engine can play it back in tune. The two textures are
cut to a loop whose end is folded over its start. The drum kits keep three
takes of each drum, trimmed to the hit.

The format is a twelve-byte header, each note's pitch and length, then 16-bit
samples: see `src/engine/recordings.ts`. It is not a compressed format, so
every machine reads the same numbers.
